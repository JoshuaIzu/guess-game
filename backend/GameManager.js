const Game = require('./Game');

class GameManager {
    constructor() {
        this.sessions = new Map();
    }

createOrJoinSession(sessionId, socketId, username) {
    if (!this.sessions.has(sessionId)) {
        this.sessions.set(sessionId, new Game(sessionId, socketId));
    }
    const session = this.sessions.get(sessionId);
    session.addPlayer(socketId, username);
    return session;
}

    removePlayer(socketId) {
        let removedFromSession = null;
        let isSessionEmpty = false;
        let newGmAssigned = false;

        this.sessions.forEach((session, sessionId) => {
            if (session.players.has(socketId)) {
                removedFromSession = sessionId;
                const result = session.removePlayer(socketId);
                
                if (result.isEmpty) {
                    session.clearTimer();
                    this.sessions.delete(sessionId);
                    isSessionEmpty = true;
                } else {
                    newGmAssigned = result.newGmAssigned;
                }
            }
        });
        return { removedFromSession, isSessionEmpty, newGmAssigned };
    }
    getSession(sessionId) {
        return this.sessions.get(sessionId);
    }
}

module.exports = new GameManager();