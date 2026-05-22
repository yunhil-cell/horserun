import { initializeApp } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-app.js";
import { getDatabase, ref, set, onValue, update, remove, get, runTransaction } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-database.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAzDc8nErqYcYYy-itp2Tk9WZExy3PBlIU",
  authDomain: "battleship-f08f8.firebaseapp.com",
  databaseURL: "https://battleship-f08f8-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "battleship-f08f8",
  storageBucket: "battleship-f08f8.firebasestorage.app",
  messagingSenderId: "1146329001",
  appId: "1:1146329001:web:f2d698e5661582ee1f96b8"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);

const DB_ROOT = "horserun";
const BOARD_SIZE = 11;
const CENTER = { r: 5, c: 5 };
const TURN_SECONDS = 20;

let myUid = "";
let myNickname = "";
let currentRoom = "";
let latestRoomData = null;
let currentStatus = "setup";
let selectedPieceId = "";
let movableCells = [];
let timerInterval = null;
let lastTimeoutTurnKey = "";
let isStartingRound = false;
let isEndingTurn = false;
let isFinishingRound = false;
let finishHandled = false;

const rows = ["a","b","c","d","e","f","g","h","i","j","k"];

function cellKey(r, c) {
    return `${r}_${c}`;
}

function cellLabel(r, c) {
    return `${rows[r]}${c + 1}`;
}

function pos(label) {
    const rowChar = label[0];
    const colNum = Number(label.slice(1));
    return {
        r: rows.indexOf(rowChar),
        c: colNum - 1
    };
}

function isInside(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

function isOasis(r, c) {
    return r === CENTER.r && c === CENTER.c;
}

function isGrass(r, c) {
    return Math.abs(r - CENTER.r) <= 1 && Math.abs(c - CENTER.c) <= 1 && !isOasis(r, c);
}

function isDesert(r, c) {
    return !isOasis(r, c) && !isGrass(r, c);
}

function getCellType(r, c) {
    if (isOasis(r, c)) return "oasis";
    if (isGrass(r, c)) return "grass";
    return "desert";
}

function makePiece(owner, label) {
    const p = pos(label);
    return {
        owner,
        r: p.r,
        c: p.c
    };
}

function getInitialPieces() {
    return {
        p1_1: makePiece("p1", "a1"),
        p1_2: makePiece("p1", "a2"),
        p1_3: makePiece("p1", "a3"),
        p1_4: makePiece("p1", "b1"),
        p1_5: makePiece("p1", "c1"),
        p1_6: makePiece("p1", "k9"),
        p1_7: makePiece("p1", "k10"),
        p1_8: makePiece("p1", "k11"),
        p1_9: makePiece("p1", "j11"),
        p1_10: makePiece("p1", "i11"),

        p2_1: makePiece("p2", "a9"),
        p2_2: makePiece("p2", "a10"),
        p2_3: makePiece("p2", "a11"),
        p2_4: makePiece("p2", "b11"),
        p2_5: makePiece("p2", "c11"),
        p2_6: makePiece("p2", "i1"),
        p2_7: makePiece("p2", "j1"),
        p2_8: makePiece("p2", "k1"),
        p2_9: makePiece("p2", "k2"),
        p2_10: makePiece("p2", "k3")
    };
}

function getOccupiedMap(pieces) {
    const occupied = {};

    Object.entries(pieces || {}).forEach(([id, piece]) => {
        occupied[cellKey(piece.r, piece.c)] = id;
    });

    return occupied;
}

function getMySide(data) {
    if (!data || !data.players || !data.players[myUid]) return "";
    return data.players[myUid].side || "";
}

function getEnemyUid(data) {
    if (!data || !data.players) return "";
    return Object.keys(data.players).find(uid => uid !== myUid) || "";
}

function getOtherUid(data, uid) {
    if (!data || !data.players) return "";
    return Object.keys(data.players).find(id => id !== uid) || "";
}

function getPlayerName(data, uid) {
    if (!data || !data.players || !data.players[uid]) return "상대방";
    return data.players[uid].nickname || "상대방";
}

function getTurnName(data) {
    if (!data || !data.currentTurn) return "";
    return getPlayerName(data, data.currentTurn);
}

function getRoundWins(data, uid) {
    if (!data || !data.players || !data.players[uid]) return 0;
    return Number(data.players[uid].roundWins || 0);
}

function buildBoard() {
    const board = document.getElementById("board");
    board.innerHTML = "";

    for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
            const cell = document.createElement("div");
            cell.className = `cell ${getCellType(r, c)}`;
            cell.dataset.r = r;
            cell.dataset.c = c;
            cell.dataset.key = cellKey(r, c);
            cell.innerText = cellLabel(r, c);
            cell.onclick = () => handleCellClick(r, c);
            board.appendChild(cell);
        }
    }
}

function clearSelection() {
    selectedPieceId = "";
    movableCells = [];

    document.querySelectorAll(".cell").forEach(cell => {
        cell.classList.remove("selected", "movable");
    });
}

function setTurnVisual(isMyTurnValue) {
    document.body.classList.toggle("my-turn-active", isMyTurnValue);
    document.getElementById("game-screen").classList.toggle("my-turn-glow", isMyTurnValue);
    document.getElementById("game-info").classList.toggle("my-turn-info", isMyTurnValue);
}

function updateSideBadge(data) {
    const badge = document.getElementById("my-side-badge");
    const side = getMySide(data);

    badge.className = "";

    if (side === "p1") {
        badge.classList.add("side-p1");
        badge.innerText = "플레이어 1";
    } else if (side === "p2") {
        badge.classList.add("side-p2");
        badge.innerText = "플레이어 2";
    } else {
        badge.innerText = "";
    }
}

function renderBoard(data) {
    document.querySelectorAll(".cell").forEach(cell => {
        cell.innerHTML = cellLabel(Number(cell.dataset.r), Number(cell.dataset.c));
        cell.classList.remove("selected", "movable");
    });

    if (!data || !data.pieces) return;

    const mySide = getMySide(data);

    Object.entries(data.pieces).forEach(([id, piece]) => {
        const cell = document.querySelector(`.cell[data-key="${cellKey(piece.r, piece.c)}"]`);
        if (!cell) return;

        cell.innerHTML = "";

        const pieceEl = document.createElement("div");
        pieceEl.className = `piece ${piece.owner}`;

        if (piece.owner === mySide) {
            pieceEl.classList.add("my-piece");
        } else {
            pieceEl.classList.add("not-my-piece");
        }

        pieceEl.innerText = "🐎";
        pieceEl.onclick = (event) => {
            event.stopPropagation();
            handlePieceClick(id);
        };

        cell.appendChild(pieceEl);
    });

    if (selectedPieceId && data.pieces[selectedPieceId]) {
        const piece = data.pieces[selectedPieceId];
        const selectedCell = document.querySelector(`.cell[data-key="${cellKey(piece.r, piece.c)}"]`);

        if (selectedCell) {
            selectedCell.classList.add("selected");
        }

        movableCells.forEach(move => {
            const cell = document.querySelector(`.cell[data-key="${cellKey(move.r, move.c)}"]`);

            if (cell) {
                cell.classList.add("movable");
            }
        });
    }
}

function getLegalMoves(pieceId, data) {
    if (!data || !data.pieces || !data.pieces[pieceId]) return [];

    const piece = data.pieces[pieceId];
    const occupied = getOccupiedMap(data.pieces);
    const moves = [];

    const slideDirs = [
        { dr: -1, dc: 0 },
        { dr: 1, dc: 0 },
        { dr: 0, dc: -1 },
        { dr: 0, dc: 1 }
    ];

    slideDirs.forEach(dir => {
        let r = piece.r + dir.dr;
        let c = piece.c + dir.dc;

        while (isInside(r, c) && !occupied[cellKey(r, c)]) {
            moves.push({ r, c, type: "slide" });
            r += dir.dr;
            c += dir.dc;
        }
    });

    const knightMoves = [
        { dr: -2, dc: -1 },
        { dr: -2, dc: 1 },
        { dr: -1, dc: -2 },
        { dr: -1, dc: 2 },
        { dr: 1, dc: -2 },
        { dr: 1, dc: 2 },
        { dr: 2, dc: -1 },
        { dr: 2, dc: 1 }
    ];

    knightMoves.forEach(move => {
        const r = piece.r + move.dr;
        const c = piece.c + move.dc;

        if (!isInside(r, c)) return;
        if (occupied[cellKey(r, c)]) return;
        if (!isDesert(r, c)) return;

        moves.push({ r, c, type: "knight" });
    });

    return moves;
}

function isMyTurn(data) {
    return data && data.status === "playing" && data.currentTurn === myUid;
}

function handlePieceClick(pieceId) {
    if (!latestRoomData || latestRoomData.status !== "playing") return;

    if (!isMyTurn(latestRoomData)) {
        alert("아직 내 차례가 아닙니다.");
        return;
    }

    const piece = latestRoomData.pieces[pieceId];
    const mySide = getMySide(latestRoomData);

    if (!piece || piece.owner !== mySide) {
        alert("자신의 말만 선택할 수 있습니다.");
        return;
    }

    if (selectedPieceId === pieceId) {
        clearSelection();
        return;
    }

    selectedPieceId = pieceId;
    movableCells = getLegalMoves(pieceId, latestRoomData);
    renderBoard(latestRoomData);
}

async function handleCellClick(r, c) {
    if (!selectedPieceId) return;

    const target = movableCells.find(move => move.r === r && move.c === c);
    if (!target) return;

    await moveSelectedPiece(r, c);
}

async function moveSelectedPiece(r, c) {
    if (!latestRoomData || !selectedPieceId) return;
    if (!isMyTurn(latestRoomData)) return;

    const pieceId = selectedPieceId;
    const targetKey = cellKey(r, c);
    const canMove = movableCells.some(move => move.r === r && move.c === c);

    if (!canMove) return;

    clearSelection();

    try {
        const roomSnapshot = await get(ref(db, `${DB_ROOT}/${currentRoom}`));
        const freshData = roomSnapshot.val();

        if (!freshData || freshData.status !== "playing") return;
        if (freshData.currentTurn !== myUid) return;
        if (!freshData.pieces || !freshData.pieces[pieceId]) return;

        const freshMoves = getLegalMoves(pieceId, freshData);
        const stillLegal = freshMoves.some(move => cellKey(move.r, move.c) === targetKey);

        if (!stillLegal) {
            alert("현재 이동할 수 없는 위치입니다.");
            return;
        }

        if (isOasis(r, c)) {
            await finishRound(myUid, pieceId, r, c, freshData);
            return;
        }

        const enemyUid = getEnemyUid(freshData);
        if (!enemyUid) return;

        const updates = {};
        updates[`${DB_ROOT}/${currentRoom}/pieces/${pieceId}/r`] = r;
        updates[`${DB_ROOT}/${currentRoom}/pieces/${pieceId}/c`] = c;
        updates[`${DB_ROOT}/${currentRoom}/currentTurn`] = enemyUid;
        updates[`${DB_ROOT}/${currentRoom}/turnStartedAt`] = Date.now();
        updates[`${DB_ROOT}/${currentRoom}/lastMove`] = {
            pieceId,
            from: freshData.pieces[pieceId],
            to: { r, c },
            movedBy: myUid,
            at: Date.now()
        };

        await update(ref(db), updates);
    } catch (error) {
        console.error("이동 실패:", error);
        alert("이동에 실패했습니다. 다시 시도하세요.");
    }
}

async function finishRound(winnerUid, pieceId, r, c, freshData) {
    if (isFinishingRound) return;
    isFinishingRound = true;

    try {
        const statusRef = ref(db, `${DB_ROOT}/${currentRoom}/status`);
        const txResult = await runTransaction(statusRef, status => {
            if (status === "playing") return "roundFinished";
            return;
        });

        if (!txResult.committed || txResult.snapshot.val() !== "roundFinished") return;

        const currentWins = getRoundWins(freshData, winnerUid);
        const newWins = currentWins + 1;
        const finalWinner = newWins >= 2 ? winnerUid : "";

        const updates = {};
        updates[`${DB_ROOT}/${currentRoom}/pieces/${pieceId}/r`] = r;
        updates[`${DB_ROOT}/${currentRoom}/pieces/${pieceId}/c`] = c;
        updates[`${DB_ROOT}/${currentRoom}/roundWinner`] = winnerUid;
        updates[`${DB_ROOT}/${currentRoom}/finalWinner`] = finalWinner;
        updates[`${DB_ROOT}/${currentRoom}/currentTurn`] = "";
        updates[`${DB_ROOT}/${currentRoom}/players/${winnerUid}/roundWins`] = newWins;

        if (finalWinner) {
            updates[`${DB_ROOT}/${currentRoom}/status`] = "finished";
        }

        await update(ref(db), updates);
    } catch (error) {
        console.error("라운드 종료 실패:", error);
    } finally {
        isFinishingRound = false;
    }
}

async function passTurnByTimeout(data) {
    if (!data || data.status !== "playing") return;
    if (!data.currentTurn || !data.turnStartedAt) return;

    const elapsed = Math.floor((Date.now() - data.turnStartedAt) / 1000);
    if (elapsed < TURN_SECONDS) return;

    const turnKey = `${data.roundNo}_${data.currentTurn}_${data.turnStartedAt}`;
    if (lastTimeoutTurnKey === turnKey) return;
    lastTimeoutTurnKey = turnKey;

    if (isEndingTurn) return;
    isEndingTurn = true;

    try {
        const roomSnapshot = await get(ref(db, `${DB_ROOT}/${currentRoom}`));
        const freshData = roomSnapshot.val();

        if (!freshData || freshData.status !== "playing") return;

        const freshElapsed = Math.floor((Date.now() - freshData.turnStartedAt) / 1000);
        if (freshElapsed < TURN_SECONDS) return;

        const nextUid = getOtherUid(freshData, freshData.currentTurn);
        if (!nextUid) return;

        await update(ref(db, `${DB_ROOT}/${currentRoom}`), {
            currentTurn: nextUid,
            turnStartedAt: Date.now(),
            lastTimeoutBy: freshData.currentTurn
        });

        clearSelection();
    } catch (error) {
        console.error("시간 초과 턴 넘김 실패:", error);
    } finally {
        isEndingTurn = false;
    }
}

function startLocalTimer() {
    clearInterval(timerInterval);

    const timerBox = document.getElementById("timer-box");

    function tick() {
        if (!latestRoomData || latestRoomData.status !== "playing" || !latestRoomData.turnStartedAt) {
            timerBox.innerText = "--";
            timerBox.classList.remove("warning");
            return;
        }

        const elapsed = Math.floor((Date.now() - latestRoomData.turnStartedAt) / 1000);
        const remain = Math.max(0, TURN_SECONDS - elapsed);

        timerBox.innerText = remain;
        timerBox.classList.toggle("warning", remain <= 5);

        if (remain <= 0) {
            passTurnByTimeout(latestRoomData);
        }
    }

    tick();
    timerInterval = setInterval(tick, 500);
}

async function tryStartFirstRound(data) {
    if (isStartingRound) return;
    if (!data || data.status !== "setup") return;

    const playerIds = data.players ? Object.keys(data.players) : [];
    if (playerIds.length !== 2) return;

    isStartingRound = true;

    try {
        const statusRef = ref(db, `${DB_ROOT}/${currentRoom}/status`);
        const txResult = await runTransaction(statusRef, status => {
            if (status === "setup") return "starting";
            return;
        });

        if (!txResult.committed || txResult.snapshot.val() !== "starting") return;

        const shuffled = Math.random() < 0.5 ? playerIds : [playerIds[1], playerIds[0]];
        const p1Uid = shuffled[0];
        const p2Uid = shuffled[1];
        const firstUid = Math.random() < 0.5 ? p1Uid : p2Uid;

        const updates = {};
        updates[`${DB_ROOT}/${currentRoom}/status`] = "playing";
        updates[`${DB_ROOT}/${currentRoom}/roundNo`] = 1;
        updates[`${DB_ROOT}/${currentRoom}/currentTurn`] = firstUid;
        updates[`${DB_ROOT}/${currentRoom}/turnStartedAt`] = Date.now();
        updates[`${DB_ROOT}/${currentRoom}/roundWinner`] = "";
        updates[`${DB_ROOT}/${currentRoom}/finalWinner`] = "";
        updates[`${DB_ROOT}/${currentRoom}/pieces`] = getInitialPieces();
        updates[`${DB_ROOT}/${currentRoom}/players/${p1Uid}/side`] = "p1";
        updates[`${DB_ROOT}/${currentRoom}/players/${p2Uid}/side`] = "p2";
        updates[`${DB_ROOT}/${currentRoom}/players/${p1Uid}/roundWins`] = 0;
        updates[`${DB_ROOT}/${currentRoom}/players/${p2Uid}/roundWins`] = 0;
        updates[`${DB_ROOT}/${currentRoom}/players/${p1Uid}/isReady`] = false;
        updates[`${DB_ROOT}/${currentRoom}/players/${p2Uid}/isReady`] = false;

        await update(ref(db), updates);
    } catch (error) {
        console.error("첫 라운드 시작 실패:", error);
        await update(ref(db, `${DB_ROOT}/${currentRoom}`), { status: "setup" }).catch(console.error);
    } finally {
        isStartingRound = false;
    }
}

async function tryStartNextRound(data) {
    if (isStartingRound) return;
    if (!data || data.status !== "roundFinished") return;

    const playerIds = data.players ? Object.keys(data.players) : [];
    if (playerIds.length !== 2) return;

    const bothReady = playerIds.every(uid => data.players[uid].isReady === true);
    if (!bothReady) return;

    isStartingRound = true;

    try {
        const statusRef = ref(db, `${DB_ROOT}/${currentRoom}/status`);
        const txResult = await runTransaction(statusRef, status => {
            if (status === "roundFinished") return "starting";
            return;
        });

        if (!txResult.committed || txResult.snapshot.val() !== "starting") return;

        const firstUid = data.roundWinner || playerIds[0];

        const updates = {};
        updates[`${DB_ROOT}/${currentRoom}/status`] = "playing";
        updates[`${DB_ROOT}/${currentRoom}/roundNo`] = Number(data.roundNo || 1) + 1;
        updates[`${DB_ROOT}/${currentRoom}/currentTurn`] = firstUid;
        updates[`${DB_ROOT}/${currentRoom}/turnStartedAt`] = Date.now();
        updates[`${DB_ROOT}/${currentRoom}/roundWinner`] = "";
        updates[`${DB_ROOT}/${currentRoom}/pieces`] = getInitialPieces();

        playerIds.forEach(uid => {
            updates[`${DB_ROOT}/${currentRoom}/players/${uid}/isReady`] = false;
        });

        await update(ref(db), updates);
    } catch (error) {
        console.error("다음 라운드 시작 실패:", error);
        await update(ref(db, `${DB_ROOT}/${currentRoom}`), { status: "roundFinished" }).catch(console.error);
    } finally {
        isStartingRound = false;
    }
}

document.getElementById("ready-btn").onclick = async () => {
    if (!currentRoom || !myUid) return;

    try {
        await update(ref(db, `${DB_ROOT}/${currentRoom}/players/${myUid}`), {
            isReady: true
        });

        document.getElementById("ready-btn").classList.add("hidden");
        document.getElementById("game-info").innerText = "준비 완료. 상대방을 기다리는 중...";
    } catch (error) {
        console.error("준비 처리 실패:", error);
        alert("준비 처리에 실패했습니다.");
    }
};

async function enterGame(roomCode, isCreating) {
    myNickname = document.getElementById("nickname").value.trim();

    if (!myNickname) {
        alert("닉네임 또는 팀명을 입력하세요.");
        return;
    }

    try {
        const roomRef = ref(db, `${DB_ROOT}/${roomCode}`);
        const roomSnapshot = await get(roomRef);
        const roomData = roomSnapshot.val();

        if (isCreating) {
            if (roomData) {
                alert("이미 존재하는 방 코드입니다. 다시 시도하세요.");
                return;
            }
        } else {
            if (!roomData) {
                alert("존재하지 않는 입장 코드입니다.");
                return;
            }

            if (["playing", "starting", "roundFinished", "finished"].includes(roomData.status)) {
                alert("이미 진행 중인 경기입니다.");
                return;
            }

            const playerCount = roomData.players ? Object.keys(roomData.players).length : 0;
            if (playerCount >= 2) {
                alert("경기장이 가득 찼습니다.");
                return;
            }
        }

        currentRoom = roomCode;

        const userCred = await signInAnonymously(auth);
        myUid = userCred.user.uid;

        await set(ref(db, `${DB_ROOT}/${currentRoom}/players/${myUid}`), {
            nickname: myNickname,
            side: "",
            roundWins: 0,
            isReady: false
        });

        if (isCreating) {
            await update(ref(db, `${DB_ROOT}/${currentRoom}`), {
                status: "setup",
                createdAt: Date.now()
            });
        }

        document.getElementById("auth-screen").classList.add("hidden");
        document.getElementById("game-screen").classList.remove("hidden");
        document.getElementById("display-room").innerText = `코드: ${currentRoom}`;
        document.getElementById("display-name").innerText = myNickname;

        selectedPieceId = "";
        movableCells = [];
        latestRoomData = null;
        currentStatus = "setup";
        lastTimeoutTurnKey = "";
        finishHandled = false;

        buildBoard();
        listenToRoom();
    } catch (error) {
        console.error("입장 실패:", error);
        alert("입장 실패. 네트워크 또는 Firebase 설정을 확인하세요.");
    }
}

document.getElementById("create-room-btn").onclick = async () => {
    let uniqueCode = "";
    let isUnique = false;

    while (!isUnique) {
        const randomCode = Math.floor(1000 + Math.random() * 9000).toString();
        const roomSnapshot = await get(ref(db, `${DB_ROOT}/${randomCode}`));

        if (!roomSnapshot.exists()) {
            uniqueCode = randomCode;
            isUnique = true;
        }
    }

    enterGame(uniqueCode, true);
};

document.getElementById("join-room-btn").onclick = () => {
    const codeInput = document.getElementById("join-code").value.trim();

    if (!codeInput) {
        alert("입장 코드를 입력하세요.");
        return;
    }

    enterGame(codeInput, false);
};

document.getElementById("global-reset-btn").onclick = () => {
    const pw = document.getElementById("global-reset-pw").value;

    if (pw === "reset") {
        remove(ref(db, DB_ROOT));
        alert("모든 말 달리자 경기장이 초기화되었습니다.");
    } else {
        alert("암호가 틀렸습니다.");
    }
};

document.getElementById("rules-btn").onclick = () => {
    document.getElementById("rules-modal").classList.remove("hidden");
};

document.getElementById("rules-btn-game").onclick = () => {
    document.getElementById("rules-modal").classList.remove("hidden");
};

document.getElementById("rules-close-btn").onclick = () => {
    document.getElementById("rules-modal").classList.add("hidden");
};

document.getElementById("rules-modal").onclick = (event) => {
    if (event.target.id === "rules-modal") {
        document.getElementById("rules-modal").classList.add("hidden");
    }
};

function listenToRoom() {
    onValue(ref(db, `${DB_ROOT}/${currentRoom}`), (snapshot) => {
        const data = snapshot.val();

        if (!data) {
            location.reload();
            return;
        }

        latestRoomData = data;
        currentStatus = data.status || "setup";

        const info = document.getElementById("game-info");
        const turnInfo = document.getElementById("turn-info");
        const roundInfo = document.getElementById("round-info");
        const readyBtn = document.getElementById("ready-btn");
        const timerBox = document.getElementById("timer-box");

        const myWins = getRoundWins(data, myUid);
        document.getElementById("my-round-wins").innerText = myWins;
        roundInfo.innerText = `${data.roundNo || 1}라운드`;

        updateSideBadge(data);
        renderBoard(data);

        const myTurnValue = isMyTurn(data);
        setTurnVisual(myTurnValue);

        if (data.status !== "playing") {
            timerBox.innerText = "--";
            timerBox.classList.remove("warning");
            clearInterval(timerInterval);
        } else {
            startLocalTimer();
        }

        if (data.status === "setup") {
            clearSelection();
            readyBtn.classList.add("hidden");

            const playerCount = data.players ? Object.keys(data.players).length : 0;

            if (playerCount < 2) {
                info.innerText = "상대방의 입장을 기다리는 중...";
                turnInfo.innerText = "대기 중";
            } else {
                info.innerText = "상대방이 입장했습니다. 선후공을 정하는 중...";
                turnInfo.innerText = "경기 시작 준비";
            }
        }

        else if (data.status === "starting") {
            readyBtn.classList.add("hidden");
            info.innerText = "라운드를 준비하는 중...";
            turnInfo.innerText = "준비 중";
        }

        else if (data.status === "playing") {
            readyBtn.classList.add("hidden");

            if (myTurnValue) {
                info.innerText = "🔥 내 차례입니다. 이동할 말을 선택하세요.";
                turnInfo.innerText = "내 차례";
            } else {
                const name = getTurnName(data);
                info.innerText = `⏳ ${name}님의 차례입니다. 기다리세요.`;
                turnInfo.innerText = `${name}님 차례`;
                clearSelection();
            }
        }

        else if (data.status === "roundFinished") {
            clearSelection();
            const winnerName = getPlayerName(data, data.roundWinner);

            turnInfo.innerText = "라운드 종료";
            info.innerText = `🏁 ${winnerName}님이 오아시스에 도착했습니다. 라운드 승리!`;

            const myPlayer = data.players ? data.players[myUid] : null;

            if (myPlayer && myPlayer.isReady) {
                readyBtn.classList.add("hidden");
                info.innerText = "준비 완료. 상대방을 기다리는 중...";
            } else {
                readyBtn.classList.remove("hidden");
            }
        }

        else if (data.status === "finished") {
            clearSelection();
            readyBtn.classList.add("hidden");
            turnInfo.innerText = "경기 종료";

            if (data.finalWinner === myUid) {
                info.innerText = "🏆 최종 승리! 5초 뒤 대기실로 이동합니다.";
            } else {
                info.innerText = "💀 최종 패배... 5초 뒤 대기실로 이동합니다.";
            }

            if (!finishHandled) {
                finishHandled = true;

                setTimeout(() => {
                    remove(ref(db, `${DB_ROOT}/${currentRoom}`));
                }, 5000);
            }
        }

        tryStartFirstRound(data).catch(console.error);
        tryStartNextRound(data).catch(console.error);
    });
}