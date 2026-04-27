<template>
  <div>
    <div v-if="!isConnected" class="auth-screen">
      <div class="modal">
        <h2>Guess Game</h2>
        <input
          v-model="loginData.username"
          type="text"
          placeholder="Enter Username (2-20 chars)"
          maxlength="20"
          @keyup.enter="joinSession"
        />
        <input
          v-model="loginData.sessionId"
          type="text"
          placeholder="Enter Session ID (Alphanumeric)"
          maxlength="15"
          @keyup.enter="joinSession"
        />
        <button @click="joinSession">Establish Connection</button>
      </div>
    </div>

    <div v-else class="game-wrapper">
      <div class="header">
        <div><strong>Session:</strong> <span>{{ loginData.sessionId }}</span></div>
        <div><strong>Connected Players:</strong> <span>{{ playerCount }}</span></div>
        <div>
          <strong>Round:</strong>
          <span>{{ currentRound }}/{{ maxRounds || '-' }}</span>
        </div>
        <div v-if="timerActive" id="timer-display">
          <strong>Time Remaining:</strong> <span>{{ timerSeconds }}</span>s
        </div>
      </div>

      <div class="scoreboard">
        <div
          v-for="player in sortedPlayers"
          :key="player.username"
          style="padding: 5px; border-radius: 4px; background: rgba(255,255,255,0.05);"
        >
          <span v-if="player.isGameMaster" style="color:#8957e5;">[GM] </span>
          {{ player.username }}: <strong>{{ player.score }}</strong>
        </div>
      </div>

      <div id="chat-window" ref="chatContainer">
        <div
          v-for="(msg, index) in messages"
          :key="index"
          :class="['message', getMessageClass(msg.sender)]"
        >
          {{ msg.sender === 'System' ? msg.text : `${msg.sender}: ${msg.text}` }}
        </div>
      </div>

      <div class="controls">
        <div
          v-if="sessionState === 'COMPLETED' && finalSummary"
          class="panel"
        >
          <div style="color:#58a6ff; font-weight:bold; font-size:0.95em; text-transform:uppercase;">
            Session Completed
          </div>
          <div>{{ finalSummary }}</div>
          <div v-if="isGM" style="margin-top: 15px;">
            <button
                @click="restartSession"
                style="width: 100%; background: #238636; color: white; padding: 10px; font-weight: bold;"
            >
              Continue to New Session
            </button>
          </div>
          <div v-else style="margin-top: 10px; color: #8b949e; font-style: italic; font-size: 0.85em;">
            Waiting for Game Master to start a new session...
          </div>
        </div>

        <div v-if="activeQuestion" id="active-question-display">
          ACTIVE QUESTION: {{ activeQuestion }}
        </div>  
        <div v-if="isGM && sessionState === 'LOBBY'" class="panel gm-panel">
          <div
            style="
              color: #8957e5;
              font-weight: bold;
              font-size: 0.9em;
              text-transform: uppercase;
            "
          >
            Game Master Controls
          </div>

          <input
            v-model="gmForm.question"
            type="text"
            placeholder="Formulate Trivia Question..."
          />
          <input
            v-model="gmForm.answer"
            type="text"
            placeholder="Exact Answer..."
          />

          <div style="height: 1px; background: #30363d; margin: 8px 0;" />

          <input
            v-model="aiForm.topic"
            type="text"
            placeholder="AI Topic (e.g. space, history, football)"
          />
          <select
            v-model="aiForm.difficulty"
            style="
              padding: 10px;
              background: #0d1117;
              border: 1px solid #30363d;
              color: white;
              border-radius: 4px;
            "
          >
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>

          <div class="button-row  gm-actions-row">
            <button @click="setupGame">Lock Entry</button>
            <button
              :disabled="isGeneratingAi"
              @click="setupGameAi"
            >
              {{ isGeneratingAi ? 'Consulting AI...' : 'Generate QA with AI' }}
            </button>
            <button  @click="restartSession">
              Restart Session
            </button>
          </div>

          <div class="button-row transfer-row">
            <input
              v-model="transferTarget"
              placeholder="New GM Username"
              @keyup.enter="transferGm"
            />
            <button @click="transferGm">Transfer GM</button>
          </div>

          <div class="button-row">
            <button
              :disabled="!canStartGame || sessionState === 'COMPLETED'"
              @click="startGame"
            >
              Start Game
            </button>
            <button
              :disabled="sessionState === 'COMPLETED'"
              style="background: #da3633;"
              @click="endSession"
            >
              End Session
            </button>
          </div>
        </div>
        <div v-if="!isGM && sessionState === 'IN_PROGRESS'" class="panel">
          <div style="color:#f2cc60; font-weight:bold; font-size: 0.9em; text-transform: uppercase;">
            Submit Response
          </div>
          <input
            v-model="playerGuess"
            type="text"
            placeholder="Type your guess here..."
            @keyup.enter="submitGuess"
            ref="guessInputRef"
          />
          <button @click="submitGuess" :disabled="attemptsLeft <= 0">Transmit Guess</button>
          <div
            id="attempts-display"
            :style="{ color: attemptsLeft === 0 ? '#f85149' : '#8b949e', fontSize: '0.85em' }"
          >
            Attempts remaining: {{ attemptsLeft }}
          </div>
        </div>

        <div class="chat-input-area">
          <input
            v-model="chatInput"
            type="text"
            placeholder="Broadcast a message to the session..."
            maxlength="250"
            @keyup.enter="sendChat"
          />
          <button @click="sendChat">Send</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, nextTick, onBeforeUnmount } from 'vue';
import { io } from 'socket.io-client';

const socket = io({
  path: '/socket.io',
});


const isConnected = ref(false);
const isGM = ref(false);
const sessionState = ref('LOBBY');
const playerCount = ref(0);
const players = ref([]);

const currentRound = ref(0);
const maxRounds = ref(0);
const finalSummary = ref('');

const loginData = reactive({ username: '', sessionId: '' });
const gmForm = reactive({ question: '', answer: '' });
const canStartGame = ref(false);

const aiForm = reactive({ topic: '', difficulty: 'easy' });
const isGeneratingAi = ref(false);
const transferTarget = ref('');

const activeQuestion = ref('');
const playerGuess = ref('');
const chatInput = ref('');
const messages = ref([]);
const attemptsLeft = ref(3);

const timerSeconds = ref(0);
const timerActive = ref(false);
let timerInterval = null;


const chatContainer = ref(null);
const guessInputRef = ref(null);


const sortedPlayers = computed(() => {
  return [...players.value].sort((a, b) => b.score - a.score);
});


const getMessageClass = (sender) => {
  if (sender === 'System') return 'msg-system';
  if (sender.includes('(Game Master)')) return 'msg-gm';
  return 'msg-player';
};

const scrollToBottom = async () => {
  await nextTick();
  if (chatContainer.value) {
    chatContainer.value.scrollTop = chatContainer.value.scrollHeight;
  }
};

const addMessage = (sender, text) => {
  messages.value.push({ sender, text });
  scrollToBottom();
};

const startTimer = (seconds) => {
  stopTimer();
  timerSeconds.value = Number(seconds) || 0;
  timerActive.value = timerSeconds.value > 0;

  if (!timerActive.value) return;

  timerInterval = setInterval(() => {
    timerSeconds.value -= 1;
    if (timerSeconds.value <= 0) {
      stopTimer();
    }
  }, 1000);
};

const stopTimer = () => {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  timerActive.value = false;
};


const joinSession = () => {
  if (!loginData.username || !loginData.sessionId) {
    alert('Fields cannot be empty.');
    return;
  }

  socket.emit('joinSession', { ...loginData }, (response) => {
    if (response?.error) {
      alert(`Connection Failed: ${response.error}`);
      return;
    }

    isConnected.value = true;
    isGM.value = !!response?.isGameMaster;
  });
};

const setupGame = () => {
  socket.emit('setup_game', { ...gmForm }, (response) => {
    if (response?.error) {
      alert(`Parameter Error: ${response.error}`);
    } else {
      canStartGame.value = true;
    }
  });
};

const setupGameAi = () => {
  isGeneratingAi.value = true;

  socket.emit('setup_game_ai', { ...aiForm }, (response) => {
    isGeneratingAi.value = false;

    if (response?.error) {
      alert(`AI Error: ${response.error}`);
      return;
    }

    canStartGame.value = true;

    if (response?.data?.question) gmForm.question = response.data.question;
    if (response?.data?.answer) gmForm.answer = response.data.answer;
  });
};


const restartSession = () => {
  socket.emit('restart_session', {}, (response) => {
    if (response?.error) {
      alert(`Restart Error: ${response.error}`);
    }
  });
};

const transferGm = () => {
  const username = transferTarget.value.trim();
  if (!username) return;

  socket.emit('transfer_gm', { username }, (response) => {
    if (response?.error) {
      alert(`Transfer Error: ${response.error}`);
      return;
    }
    transferTarget.value = '';
  });
};

const startGame = () => {
  socket.emit('start_game', {}, (response) => {
    if (response?.error) {
      alert(`Initiation Error: ${response.error}`);
    }
  });
};

const submitGuess = () => {
  if (!playerGuess.value.trim() || attemptsLeft.value <= 0) return;

  socket.emit('submit_answer', { guess: playerGuess.value }, (response) => {
    if (response?.error) {
      alert(response.error);
    } else {
      playerGuess.value = '';
    }
  });
};

const sendChat = () => {
  if (!chatInput.value.trim()) return;
  socket.emit('send_chat', { message: chatInput.value });
  chatInput.value = '';
};

const endSession = () => {
  const confirmEnd = window.confirm('End this session for all players?');
  if (!confirmEnd) return;

  socket.emit('end_session', {}, (response) => {
    if (response?.error) {
      alert(`End Session Error: ${response.error}`);
    }
  });
};


onMounted(() => {
  socket.on('sessionUpdate', (sessionData) => {
    playerCount.value = sessionData.playerCount;
    sessionState.value = sessionData.state;
    players.value = sessionData.players;

    currentRound.value = sessionData.currentRound || 0;
    maxRounds.value = sessionData.maxRounds || 0;

    const myProfile = sessionData.players.find((p) => p.username === loginData.username);
    if (myProfile) isGM.value = myProfile.isGameMaster;

    if (sessionData.state === 'LOBBY') {
      activeQuestion.value = '';
      canStartGame.value = false;
      gmForm.question = '';
      gmForm.answer = '';
    }

    if (sessionData.state === 'COMPLETED') {
      canStartGame.value = false;
      stopTimer();
      activeQuestion.value = '';
    }
  });

  socket.on('chatMessage', (payload) => {
    addMessage(payload.sender, payload.message);
  });

  socket.on('gameStarted', (payload) => {
    sessionState.value = 'IN_PROGRESS';
    activeQuestion.value = payload.question;
    attemptsLeft.value = 3;
    playerGuess.value = '';

    currentRound.value = payload.currentRound || currentRound.value;
    maxRounds.value = payload.maxRounds || maxRounds.value;

    if (!isGM.value) {
      nextTick(() => guessInputRef.value?.focus());
    } else {
      addMessage(
        'System',
        `Round ${currentRound.value}/${maxRounds.value} started. Awaiting player submissions.`
      );
    }

    startTimer(payload.timeoutSec);
  });

  socket.on('game_ended_win', (payload) => {
    stopTimer();
    addMessage('System', payload.message);
    canStartGame.value = false;
  });

  socket.on('game_ended_loss', (payload) => {
    stopTimer();
    addMessage('System', payload.winnerName || payload.message || 'Round complete.');
    canStartGame.value = false;
  });

  socket.on('game_ended_timeout', (payload) => {
    stopTimer();
    addMessage('System', payload.message || `Time expired. Correct response was: ${payload.answer}`);
    canStartGame.value = false;
  });

  socket.on('answerResult', (payload) => {
    attemptsLeft.value = payload.attemptsLeft;
  });

  socket.on('sessionEnded', (payload) => {
    stopTimer();
    sessionState.value = 'COMPLETED';
    canStartGame.value = false;
    activeQuestion.value = '';

    currentRound.value = payload.roundsPlayed || currentRound.value;
    maxRounds.value = payload.maxRounds || maxRounds.value;

    const winners = Array.isArray(payload.winners) ? payload.winners : [];
    const winnerText = winners.length > 1
      ? `Winners (tie): ${winners.join(', ')} with ${payload.topScore} points.`
      : `Winner: ${winners[0] || 'N/A'} with ${payload.topScore} points.`;

    finalSummary.value =
      payload.roundsPlayed && payload.maxRounds
        ? `Session ended after ${payload.roundsPlayed}/${payload.maxRounds} rounds. ${winnerText}`
        : `${payload.reason || 'Session ended.'} ${winnerText}`;

    addMessage('System', finalSummary.value);

    if (Array.isArray(payload.leaderboard) && payload.leaderboard.length) {
      const board = payload.leaderboard
        .map((p, idx) => `${idx + 1}. ${p.username} (${p.score})`)
        .join(' | ');
      addMessage('System', `Final Leaderboard: ${board}`);
    }
  });
});

onBeforeUnmount(() => {
  stopTimer();
  socket.off('sessionUpdate');
  socket.off('chatMessage');
  socket.off('gameStarted');
  socket.off('game_ended_win');
  socket.off('game_ended_loss');
  socket.off('game_ended_timeout');
  socket.off('answerResult');
  socket.off('sessionEnded');
});
</script>

<style>
* { box-sizing: border-box; }
html, body, #app {
  min-height: 100%;
}

body {
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
  margin: 0;
  background: #0d1117;
  color: #c9d1d9;
  min-height: 100dvh;
  overflow-x: hidden;
}

.auth-screen {
  min-height: 100dvh;
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 16px;
  overflow-y: auto;
}

.modal {
  background: #161b22;
  padding: 30px;
  border-radius: 8px;
  border: 1px solid #30363d;
  display: flex;
  flex-direction: column;
  gap: 15px;
  width: min(350px, 100%);
  text-align: center;
}

.gm-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.gm-panel .button-row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.gm-panel .button-row button {
  flex: 1 1 130px;
  min-width: 130px;
  padding: 12px 10px;
  font-size: 0.95em;
}

.gm-panel .transfer-row {
  display: flex;
  gap: 8px;
  flex-wrap: nowrap;
  align-items: center;
}

.gm-panel .transfer-row input {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
  font-size: 16px;
}

.gm-panel .transfer-row button {
  flex: 0 0 auto;
  min-width: 130px;
  white-space: nowrap;
  font-size: 16px;
}

.gm-panel .gm-actions-row {
  display: flex;
  gap: 10px;
  flex-wrap: nowrap;   /* keep all 3 on one line */
}

.gm-panel .gm-actions-row button {
  flex: 1 1 0;
  min-width: 0;        /* allows shrink without wrapping */
}


.modal input { padding: 12px; background: #0d1117; border: 1px solid #30363d; color: white; border-radius: 4px; }
.modal button { padding: 12px; background: #238636; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; }

.game-wrapper { display: flex; flex-direction: column; height: 100dvh; width: 100%; max-width: 900px; margin: 0 auto; background: #161b22; border-left: 1px solid #30363d; border-right: 1px solid #30363d; }

.header { padding: 15px 20px; background: #0d1117; border-bottom: 1px solid #30363d; display: flex; justify-content: space-between; align-items: center; font-size: 0.95em; gap: 12px; flex-wrap: wrap; }
.scoreboard { padding: 10px 20px; background: #1f2428; border-bottom: 1px solid #30363d; font-size: 0.85em; display: flex; flex-wrap: wrap; gap: 15px; }

#chat-window { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 10px; }
.message { padding: 10px 15px; border-radius: 6px; max-width: 75%; line-height: 1.4; font-size: 0.95em; word-wrap: break-word; }
.msg-system { background: #1f2428; color: #8b949e; align-self: center; text-align: center; max-width: 90%; font-style: italic; }
.msg-player { background: #1f6feb; color: white; align-self: flex-start; }
.msg-gm { background: #8957e5; color: white; align-self: flex-start; }

.controls { padding: 20px; background: #0d1117; border-top: 1px solid #30363d; display: flex; flex-direction: column; gap: 15px; }
.panel { display: flex; flex-direction: column; gap: 10px; padding: 15px; background: #161b22; border: 1px solid #30363d; border-radius: 6px; }
.panel input,
.panel select { padding: 10px; background: #0d1117; border: 1px solid #30363d; color: white; border-radius: 4px; }
.panel button { padding: 10px; background: #0d1117; color: white; border: 1px solid #30363d; border-radius: 4px; cursor: pointer; font-weight: bold; transition: background 0.2s; }
.panel button:active {  background: #111827;}
.panel button:disabled { background: #21262d; color: #8b949e; cursor: not-allowed; }

#active-question-display { font-size: 1.2em; color: #f2cc60; font-weight: bold; text-align: center; margin-bottom: 5px; }

.chat-input-area { display: flex; gap: 10px; }
.chat-input-area input { flex: 1; padding: 10px; background: #0d1117; border: 1px solid #30363d; color: white; border-radius: 4px; }
.chat-input-area button { padding: 10px 20px; background: #1f6feb; color: white; border: none; border-radius: 4px; cursor: pointer; }
</style>
