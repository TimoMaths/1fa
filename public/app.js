const socket = io();

let myId = null;
let myName = '';
let activeFriendId = null;
let currentRoomId = null;
let mySymbol = null;

const loginScreen = document.getElementById('login-screen');
const mainScreen = document.getElementById('main-screen');
const usernameInput = document.getElementById('username-input');
const loginBtn = document.getElementById('login-btn');
const myNameEl = document.getElementById('my-name');
const myIdEl = document.getElementById('my-id');
const copyIdBtn = document.getElementById('copy-id-btn');
const searchIdInput = document.getElementById('search-id-input');
const searchBtn = document.getElementById('search-btn');
const searchResult = document.getElementById('search-result');
const friendsList = document.getElementById('friends-list');
const emptyState = document.getElementById('empty-state');
const chatContainer = document.getElementById('chat-container');
const chatFriendName = document.getElementById('chat-friend-name');
const messagesBox = document.getElementById('messages-box');
const chatForm = document.getElementById('chat-form');
const msgInput = document.getElementById('msg-input');
const inviteGameBtn = document.getElementById('invite-game-btn');
const gamePanel = document.getElementById('game-panel');
const gameStatus = document.getElementById('game-status');
const resetGameBtn = document.getElementById('reset-game-btn');
const caroBoard = document.getElementById('caro-board');
const toast = document.getElementById('toast');

function showToast(text) {
    toast.textContent = text;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 3000);
}

// 1. Đăng nhập
loginBtn.onclick = () => {
    const name = usernameInput.value.trim();
    if (!name) return alert('Vui lòng nhập tên!');
    socket.emit('login', name);
};

usernameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') loginBtn.click();
});

socket.on('login_success', ({ id, name }) => {
    myId = id;
    myName = name;
    myNameEl.textContent = name;
    myIdEl.textContent = id;
    loginScreen.classList.add('hidden');
    mainScreen.classList.remove('hidden');
});

copyIdBtn.onclick = () => {
    navigator.clipboard.writeText(myId);
    showToast('Đã sao chép mã ID: ' + myId);
};

// 2. Tìm kiếm ID & Kết bạn
searchBtn.onclick = () => {
    const id = searchIdInput.value.trim();
    if (!id) return;
    socket.emit('search_user', id);
};

socket.on('search_result', (data) => {
    searchResult.classList.remove('hidden');
    if (data.error) {
        searchResult.innerHTML = `<span style="color:red">${data.error}</span>`;
        return;
    }
    searchResult.innerHTML = `
        <span><strong>${data.name}</strong> (ID: ${data.id})</span>
        ${data.isFriend ? '<span>Đã là bạn</span>' : `<button onclick="addFriend('${data.id}')">Kết bạn</button>`}
    `;
});

window.addFriend = (id) => {
    socket.emit('add_friend', id);
    searchResult.classList.add('hidden');
    searchIdInput.value = '';
    showToast('Đã kết bạn thành công!');
};

socket.on('notification', (msg) => showToast(msg));

// 3. Danh sách bạn bè
socket.on('friends_updated', (friends) => {
    friendsList.innerHTML = '';
    friends.forEach(f => {
        const li = document.createElement('li');
        li.className = `friend-item ${f.id === activeFriendId ? 'active' : ''}`;
        li.innerHTML = `
            <div>
                <strong>${f.name}</strong>
                <div style="font-size:12px;color:#666">ID: ${f.id}</div>
            </div>
            <span class="status-dot ${f.online ? 'online' : ''}" title="${f.online ? 'Online' : 'Offline'}"></span>
        `;
        li.onclick = () => openChat(f);
        friendsList.appendChild(li);
    });
});

function openChat(friend) {
    activeFriendId = friend.id;
    emptyState.classList.add('hidden');
    chatContainer.classList.remove('hidden');
    chatFriendName.textContent = `${friend.name} (ID: ${friend.id})`;
    socket.emit('load_chat', friend.id);
}

// 4. Nhắn tin
socket.on('chat_history', ({ friendId, messages }) => {
    if (friendId !== activeFriendId) return;
    messagesBox.innerHTML = '';
    messages.forEach(appendMessage);
});

socket.on('new_message', ({ chatWith, msg }) => {
    if (chatWith === activeFriendId) {
        appendMessage(msg);
    } else {
        showToast(`Tin nhắn mới từ ${msg.fromName}: ${msg.text}`);
    }
});

function appendMessage(msg) {
    const div = document.createElement('div');
    div.className = `msg ${msg.from === myId ? 'me' : 'other'}`;
    div.innerHTML = `<div>${escapeHtml(msg.text)}</div><div class="time">${msg.time}</div>`;
    messagesBox.appendChild(div);
    messagesBox.scrollTop = messagesBox.scrollHeight;
}

function escapeHtml(text) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return text.replace(/[&<>"']/g, m => map[m]);
}

chatForm.onsubmit = (e) => {
    e.preventDefault();
    const text = msgInput.value.trim();
    if (!text || !activeFriendId) return;
    socket.emit('send_message', { toId: activeFriendId, text });
    msgInput.value = '';
};

// 5. Game Cờ Caro Online
inviteGameBtn.onclick = () => {
    if (!activeFriendId) return;
    socket.emit('invite_game', activeFriendId);
};

resetGameBtn.onclick = () => {
    if (!currentRoomId) return;
    socket.emit('reset_game', currentRoomId);
};

socket.on('game_start', ({ roomId, symbol, opponentName, state }) => {
    currentRoomId = roomId;
    mySymbol = symbol;
    gamePanel.classList.remove('hidden');
    showToast(`Bắt đầu ván Cờ Caro với ${opponentName}! Bạn cầm quân ${symbol}`);
    renderBoard(state);
});

socket.on('game_update', (state) => {
    renderBoard(state);
});

function renderBoard(state) {
    caroBoard.innerHTML = '';
    if (state.winner) {
        gameStatus.textContent = state.winner === mySymbol ? 'Bạn đã THẮNG! 🎉' : 'Bạn đã thua!';
    } else {
        gameStatus.textContent = state.turn === mySymbol
            ? `Lượt của bạn (${mySymbol})`
            : `Đang chờ đối thủ (${state.turn})...`;
    }

    state.board.forEach((cellValue, index) => {
        const cell = document.createElement('div');
        cell.className = `cell ${cellValue || ''}`;
        cell.textContent = cellValue || '';
        cell.onclick = () => {
            if (!state.winner && state.turn === mySymbol && !cellValue) {
                socket.emit('make_move', { roomId: currentRoomId, index });
            }
        };
        caroBoard.appendChild(cell);
    });
}
