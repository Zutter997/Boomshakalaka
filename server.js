const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(__dirname));

const rooms = new Map();

const SUITS = ['♠', '♥', '♣', '♦'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

function createDeck() {
    const deck = [];
    for (let s of SUITS) {
        for (let r of RANKS) {
            deck.push({ suit: s, rank: r, value: RANKS.indexOf(r) + 2 });
        }
    }
    return deck;
}

function shuffle(deck) {
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

function getHandType(cards) {
    const sorted = [...cards].sort((a, b) => b.value - a.value);
    const values = sorted.map(c => c.value);
    const suits = sorted.map(c => c.suit);

    const isFlush = suits[0] === suits[1] && suits[1] === suits[2];
    const isStraight = (values[0] - values[1] === 1 && values[1] - values[2] === 1) ||
                       (values[0] === 14 && values[1] === 3 && values[2] === 2);

    const isThree = values[0] === values[1] && values[1] === values[2];
    const isPair = values[0] === values[1] || values[1] === values[2] || values[0] === values[2];

    if (isThree) return { type: 6, name: '豹子', cards: sorted };
    if (isFlush && isStraight) return { type: 5, name: '同花顺', cards: sorted };
    if (isFlush) return { type: 4, name: '金花', cards: sorted };
    if (isStraight) return { type: 3, name: '顺子', cards: sorted };
    if (isPair) return { type: 2, name: '对子', cards: sorted };
    return { type: 1, name: '单张', cards: sorted };
}

function compareHands(handA, handB) {
    const a = getHandType(handA);
    const b = getHandType(handB);
    if (a.type !== b.type) return a.type - b.type;
    for (let i = 0; i < 3; i++) {
        if (a.cards[i].value !== b.cards[i].value) {
            return a.cards[i].value - b.cards[i].value;
        }
    }
    return 0;
}

io.on('connection', (socket) => {
    console.log('玩家连接:', socket.id);

    socket.on('createRoom', (playerName) => {
        const roomCode = Math.floor(100000 + Math.random() * 900000).toString();
        rooms.set(roomCode, {
            players: [{
                id: socket.id,
                name: playerName || '玩家',
                chips: 1000,
                cards: [],
                looked: false,
                folded: false,
                bet: 0
            }],
            status: 'waiting',
            pot: 0,
            currentBet: 10,
            turnIndex: 0,
            deck: []
        });
        socket.join(roomCode);
        socket.emit('roomCreated', { roomCode, players: rooms.get(roomCode).players });
        console.log(playerName + ' 创建了房间 ' + roomCode);
    });

    socket.on('joinRoom', ({ roomCode, playerName }) => {
        const room = rooms.get(roomCode);
        if (!room) return socket.emit('errorMsg', '房间不存在');
        if (room.players.length >= 6) return socket.emit('errorMsg', '房间已满');
        if (room.status !== 'waiting') return socket.emit('errorMsg', '游戏已开始');

        room.players.push({
            id: socket.id,
            name: playerName || '玩家',
            chips: 1000,
            cards: [],
            looked: false,
            folded: false,
            bet: 0
        });
        socket.join(roomCode);

        io.to(roomCode).emit('playerJoined', room.players);
        socket.emit('joinedRoom', { roomCode, players: room.players });
        console.log(playerName + ' 加入了房间 ' + roomCode);
    });

   socket.on('startGame', (roomCode) => {
    const room = rooms.get(roomCode);
    if (!room || room.players.length < 2) return;

    room.status = 'playing';
    room.pot = 0;
    room.currentBet = 10;
    room.deck = shuffle(createDeck());

    room.players.forEach(p => {
        p.cards = [room.deck.pop(), room.deck.pop(), room.deck.pop()];
        p.looked = false;
        p.folded = false;
        p.bet = 10;
        p.chips -= 10;
        room.pot += 10;
    });

    room.turnIndex = 0;

    // 只发送公共信息，不发送具体牌面
    room.players.forEach(p => {
        io.to(p.id).emit('gameStart', {
            players: room.players.map(pl => ({
                id: pl.id,
                name: pl.name,
                chips: pl.chips,
                looked: pl.looked,
                folded: pl.folded,
                bet: pl.bet,
                cards: []          // 这里改成空数组，不提前发牌
            })),
            pot: room.pot,
            currentBet: room.currentBet,
            turnId: room.players[room.turnIndex].id
        });
    });
});

    socket.on('lookCards', (roomCode) => {
        const room = rooms.get(roomCode);
        if (!room) return;
        const player = room.players.find(p => p.id === socket.id);
        if (!player || player.looked || player.folded) return;

        player.looked = true;
        io.to(socket.id).emit('cardsLooked', player.cards);
        io.to(roomCode).emit('playerLooked', { id: socket.id });
    });

    socket.on('playerAction', ({ roomCode, action, amount }) => {
        const room = rooms.get(roomCode);
        if (!room || room.status !== 'playing') return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player || player.folded) return;
        if (room.players[room.turnIndex].id !== socket.id) return;

        if (action === 'fold') {
            player.folded = true;
        } else if (action === 'call') {
            const need = room.currentBet - player.bet;
            if (player.chips < need) return;
            player.chips -= need;
            player.bet += need;
            room.pot += need;
        } else if (action === 'raise') {
            const raiseAmount = amount || 20;
            const need = room.currentBet - player.bet + raiseAmount;
            if (player.chips < need) return;
            player.chips -= need;
            player.bet += need;
            room.currentBet = player.bet;
            room.pot += need;
        } else if (action === 'compare') {
            const others = room.players.filter(p => p.id !== socket.id && !p.folded);
            if (others.length === 0) return;
            const target = others[0];
            const result = compareHands(player.cards, target.cards);
            if (result >= 0) {
                target.folded = true;
            } else {
                player.folded = true;
            }
        }

        const alive = room.players.filter(p => !p.folded);
        if (alive.length === 1) {
            alive[0].chips += room.pot;
            room.status = 'waiting';
            io.to(roomCode).emit('gameOver', {
                winner: alive[0].name,
                pot: room.pot,
                players: room.players
            });
            return;
        }

        do {
            room.turnIndex = (room.turnIndex + 1) % room.players.length;
        } while (room.players[room.turnIndex].folded);

        room.players.forEach(p => {
            io.to(p.id).emit('updateGame', {
                players: room.players.map(pl => ({
                    id: pl.id,
                    name: pl.name,
                    chips: pl.chips,
                    looked: pl.looked,
                    folded: pl.folded,
                    bet: pl.bet,
                    cards: (pl.id === p.id && pl.looked) ? pl.cards : []
                })),
                pot: room.pot,
                currentBet: room.currentBet,
                turnId: room.players[room.turnIndex].id
            });
        });
    });

    socket.on('disconnect', () => {
        for (let [roomCode, room] of rooms) {
            const index = room.players.findIndex(p => p.id === socket.id);
            if (index !== -1) {
                const name = room.players[index].name;
                room.players.splice(index, 1);
                if (room.players.length === 0) {
                    rooms.delete(roomCode);
                } else {
                    io.to(roomCode).emit('playerJoined', room.players);
                }
                console.log(name + ' 离开了房间 ' + roomCode);
                break;
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log('====================================');
    console.log('     炸金花完整版服务器已启动！');
    console.log('     请打开: http://localhost:3000');
    console.log('====================================');
});