const { z } = require('zod');

const schemas = {
    joinSession: z.object({
        username: z.string().trim().min(2, "Username must be at least 2 characters long"),
        sessionId: z.string().trim().min(3, "Session ID must be at least 3 characters long")
    }),
    setUpGame: z.object({
        question: z.string().trim().min(5, "Question must be at least 5 characters long"),
        answer: z.string().trim().min(1, "Answer cannot be empty")
    }),
    guess: z.object({
        guess: z.string().trim().min(1, "Guess cannot be empty").max(50, "Guess is too long")
    }),
    chatMessage: z.object({
        message: z.string().trim().min(1).max(250, "Message is too long")
    }),
    setUpGameAi: z.object({
        topic: z.string().trim().max(50, "Topic is too long").optional(),
        difficulty: z.string().trim().max(20).optional(),
    })
};

const validatePayload = (schema, payload) => {
    try {
        const validData = schema.parse(payload);
        return { success: true, data: validData };
    } catch (error) {
        return { success: false, errors: error.errors.map(err => err.message) };
    }
};

module.exports = { schemas, validatePayload };





