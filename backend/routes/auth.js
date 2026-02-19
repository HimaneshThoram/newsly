const express = require('express');
const { register, login, verifyToken } = require('../controllers/authController');
const authenticateToken = require('../middleware/auth');

const router = express.Router();

// Register
router.post('/register', register);

// Login
router.post('/login', login);

// Verify token
router.get('/verify', authenticateToken, verifyToken);

module.exports = router;
