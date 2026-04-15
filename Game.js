class Game {
  constructor(sessionId, initialGameMasterId) {
    this.id = sessionId;
    this.gameMasterId = initialGameMasterId;

    this.state = "LOBBY";
    this.players = new Map();

    this.question = null;
    this.answer = null;
    this.timer = null;

    // Fixed-round session tracking
    this.currentRound = 0;
    this.maxRounds = 0;
    this.finalWinnerDeclared = false;
  }

  addPlayer(socketId, username) {
    if (this.state === "IN_PROGRESS") {
      throw new Error("Game is currently in progress, Joining is locked");
    }

    for (const [, player] of this.players) {
      if (player.username.toLowerCase() === username.toLowerCase()) {
        throw new Error("Username is already taken, Please choose another one");
      }
    }

    this.players.set(socketId, {
      id: socketId,
      username,
      score: 0,
      attemptsLeft: 3,
    });
  }

  removePlayer(socketId) {
    if (!this.players.has(socketId)) return null;

    this.players.delete(socketId);
    let newGmAssigned = false;

    if (this.players.size > 0 && this.gameMasterId === socketId) {
      const remainingPlayerIds = Array.from(this.players.keys());
      this.gameMasterId = remainingPlayerIds[0];
      newGmAssigned = true;

      if (this.state === "IN_PROGRESS") {
        this.clearTimer();
        this.state = "END_ROUND";
      }
    }

    return {
      isEmpty: this.players.size === 0,
      newGmAssigned,
    };
  }

  setTrivia(question, answer) {
    this.question = question;
    this.answer = answer.toLowerCase();
  }

  resetPlayersAttempts(maxAttempts = 3) {
    this.players.forEach((player) => {
      player.attemptsLeft = maxAttempts;
    });
  }

  clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  getSanitizedData() {
    return {
      state: this.state,
      playerCount: this.players.size,
      currentRound: this.currentRound,
      maxRounds: this.maxRounds,
      finalWinnerDeclared: this.finalWinnerDeclared,
      players: Array.from(this.players.values()).map((player) => ({
        username: player.username,
        score: player.score,
        isGameMaster: player.id === this.gameMasterId,
      })),
    };
  }
}

module.exports = Game;
