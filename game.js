const socket = io();

let myName = "";
let roomCode = "";
let myId = "";
let isMyTurn = false;

function createRoom() {
    myName = document.getElementById("playerName").value.trim() || "玩家" + Math.floor(Math.random()*100);
    socket.emit("createRoom", myName);
}

function joinRoom() {
    roomCode = document.getElementById("roomCode").value.trim();
    myName = document.getElementById("playerName").value.trim() || "玩家" + Math.floor(Math.random()*100);
    if (roomCode.length !== 6) {
        alert("房间号必须是6位数字！");
        return;
    }
    socket.emit("joinRoom", { roomCode, playerName: myName });
}

socket.on("roomCreated", (data) => {
    roomCode = data.roomCode;
    myId = socket.id;
    showGame(data.players);
    document.getElementById("startBtn").style.display = "inline-block";
});

socket.on("joinedRoom", (data) => {
    roomCode = data.roomCode;
    myId = socket.id;
    showGame(data.players);
});

socket.on("playerJoined", (players) => {
    updatePlayers(players);
});

socket.on("errorMsg", (msg) => {
    alert(msg);
});

function showGame(players) {
    document.getElementById("login").style.display = "none";
    document.getElementById("game").style.display = "block";
    document.getElementById("currentRoom").textContent = roomCode;
    updatePlayers(players);
}

function updatePlayers(players) {
    const container = document.getElementById("players");
    container.innerHTML = "<h3>当前玩家：</h3>";
    players.forEach(p => {
        const div = document.createElement("div");
        div.className = "player" + (p.folded ? " folded" : "");
        div.innerHTML = `${p.name} （筹码: ${p.chips}） ${p.folded ? '已弃牌' : ''}`;
        container.appendChild(div);
    });
}

function startGame() {
    socket.emit("startGame", roomCode);
    document.getElementById("startBtn").style.display = "none";
}

socket.on("gameStart", (data) => {
    updateGameUI(data);
});

socket.on("updateGame", (data) => {
    updateGameUI(data);
});

socket.on("cardsLooked", (cards) => {
    showMyCards(cards);
});

socket.on("gameOver", (data) => {
    alert(`游戏结束！赢家是：${data.winner}，赢得 ${data.pot} 筹码`);
    document.getElementById("startBtn").style.display = "inline-block";
    document.getElementById("actions").style.display = "none";
    document.getElementById("myCards").innerHTML = "";
    updatePlayers(data.players);
});

function updateGameUI(data) {
    document.getElementById("pot").textContent = data.pot;
    document.getElementById("currentBet").textContent = data.currentBet;

    // 更新玩家列表
    const container = document.getElementById("players");
    container.innerHTML = "<h3>当前玩家：</h3>";
    data.players.forEach(p => {
        const div = document.createElement("div");
        div.className = "player" + (p.folded ? " folded" : "") + (p.id === data.turnId ? " turn" : "");
        div.innerHTML = `${p.name} （筹码: ${p.chips}） ${p.folded ? '已弃牌' : (p.looked ? '已看牌' : '闷牌')}`;
        container.appendChild(div);
    });

   // 显示自己的牌
const me = data.players.find(p => p.id === myId);
if (me) {
    if (me.looked && me.cards && me.cards.length > 0) {
        showMyCards(me.cards);
    } else {
        showMyCards([]);   // 没看牌就显示牌背
    }
}

    // 是否轮到我
    isMyTurn = (data.turnId === myId);
    document.getElementById("actions").style.display = isMyTurn && !me.folded ? "block" : "none";
}

function showMyCards(cards) {
    const box = document.getElementById("myCards");
    if (!cards || cards.length === 0) {
        // 显示三张牌背
        box.innerHTML = `
            <div class="card back">?</div>
            <div class="card back">?</div>
            <div class="card back">?</div>
        `;
    } else {
        box.innerHTML = cards.map(c => `<div class="card">${c.suit}${c.rank}</div>`).join('');
    }
}

function lookCards() {
    socket.emit("lookCards", roomCode);
}

function doAction(action) {
    let amount = 0;
    if (action === 'raise') {
        amount = parseInt(prompt("加注金额（默认20）", "20")) || 20;
    }
    socket.emit("playerAction", { roomCode, action, amount });
}