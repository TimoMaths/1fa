const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const users = {};    // { id: { id, name, socketId, friends: [], online: true } }
const messages = {}; // { "id1_id2": [ { from, fromName, text, time } ] }
const games = {};    // { roomId: { board: [], turn: 'X', players: { X, O }, winner: null } }

function generateUniqueId() {
    let id;
    do {
        id = Math.floor(100000 + Math.random() * 900000).toString();
    } while (users[id]);
    return id;
}

function getChatKey(id1, id2) {
    return [id1, id2].sort().join('_');
}

function checkWinner(board, size = 10, winCount = 5) {
    const directions = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const player = board[r * size + c];
            if (!player) continue;
            for (const [dr, dc] of directions) {
                let count = 1;
                for (let step = 1; step < winCount; step++) {
                    const nr = r + dr * step;
                    const nc = c + dc * step;
                    if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === player) {
                        count++;
                    } else {
                        break;
                    }
                }
                if (count === winCount) return player;
            }
        }
    }
    return null;
}

io.on('connection', (socket) => {
    let currentUserId = null;

    socket.on('login', (name) => {
        const cleanName = (name || 'Người dùng').trim().slice(0, 25);
        const id = generateUniqueId();
        currentUserId = id;

        users[id] = {
            id,
            name: cleanName,
            socketId: socket.id,
            friends: [],
            online: true
        };

        socket.emit('login_success', { id, name: cleanName });
    });

    socket.on('search_user', (targetId) => {
        const target = users[(targetId || '').trim()];
        if (!target) {
            socket.emit('search_result', { error: 'Không tìm thấy mã ID này!' });
            return;
        }
        if (target.id === currentUserId) {
            socket.emit('search_result', { error: 'Đây là mã ID của bạn!' });
            return;
        }
        socket.emit('search_result', {
            id: target.id,
            name: target.name,
            online: target.online,
            isFriend: users[currentUserId]?.friends.includes(target.id)
        });
    });

    socket.on('add_friend', (targetId) => {
        const me = users[currentUserId];
        const target = users[targetId];
        if (!me || !target || me.id === target.id) return;

        if (!me.friends.includes(target.id)) {
            me.friends.push(target.id);
            target.friends.push(me.id);
        }

        const sendFriendList = (u) => {
            const list = u.friends.map(fid => ({
                id: users[fid].id,
                name: users[fid].name,
                online: users[fid].online
            }));
            io.to(u.socketId).emit('friends_updated', list);
        };

        sendFriendList(me);
        sendFriendList(target);
        io.to(target.socketId).emit('notification', `${me.name} (ID: ${me.id}) đã kết bạn với bạn!`);
    });

    socket.on('load_chat', (friendId) => {
        const key = getChatKey(currentUserId, friendId);
        socket.emit('chat_history', { friendId, messages: messages[key] || [] });
    });

    socket.on('send_message', ({ toId, text }) => {
        const me = users[currentUserId];
        const target = users[toId];
        if (!me || !target || !text || !text.trim()) return;

        const key = getChatKey(currentUserId, toId);
        if (!messages[key]) messages[key] = [];

        const msgObj = {
            from: currentUserId,
            fromName: me.name,
            text: text.trim(),
            time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
        };
        messages[key].push(msgObj);

        socket.emit('new_message', { chatWith: toId, msg: msgObj });
        io.to(target.socketId).emit('new_message', { chatWith: currentUserId, msg: msgObj });
    });

    socket.on('invite_game', (friendId) => {
        const me = users[currentUserId];
        const target = users[friendId];
        if (!me || !target || !target.online) {
            socket.emit('notification', 'Bạn bè hiện đang offline!');
            return;
        }

        const roomId = getChatKey(currentUserId, friendId);
        games[roomId] = {
            board: Array(100).fill(null),
            turn: 'X',
            players: { X: currentUserId, O: friendId },
            winner: null
        };

        io.to(me.socketId).emit('game_start', { roomId, symbol: 'X', opponentName: target.name, state: games[roomId] });
        io.to(target.socketId).emit('game_start', { roomId, symbol: 'O', opponentName: me.name, state: games[roomId] });
    });

    socket.on('make_move', ({ roomId, index }) => {
        const game = games[roomId];
        if (!game || game.winner || game.board[index]) return;

        const symbol = game.players.X === currentUserId ? 'X' : (game.players.O === currentUserId ? 'O' : null);
        if (!symbol || game.turn !== symbol) return;

        game.board[index] = symbol;
        game.winner = checkWinner(game.board);
        game.turn = symbol === 'X' ? 'O' : 'X';

        io.to(users[game.players.X]?.socketId).emit('game_update', game);
        io.to(users[game.players.O]?.socketId).emit('game_update', game);
    });

    socket.on('reset_game', (roomId) => {
        const game = games[roomId];
        if (!game) return;
        game.board = Array(100).fill(null);
        game.turn = 'X';
        game.winner = null;
        io.to(users[game.players.X]?.socketId).emit('game_update', game);
        io.to(users[game.players.O]?.socketId).emit('game_update', game);
    });

    socket.on('disconnect', () => {
        if (currentUserId && users[currentUserId]) {
            users[currentUserId].online = false;
            users[currentUserId].friends.forEach(fid => {
                const f = users[fid];
                if (f && f.online) {
                    const list = f.friends.map(id => ({ id: users[id].id, name: users[id].name, online: users[id].online }));
                    io.to(f.socketId).emit('friends_updated', list);
                }
            });
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server đang chạy tại: http://localhost:${PORT}`);
});
