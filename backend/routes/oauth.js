const express = require('express');
const passport = require('../config/passport');
const jwt = require('jsonwebtoken');

const router = express.Router();

// Google OAuth2 Routes
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

router.get('/google/callback', 
  passport.authenticate('google', { failureRedirect: '/login.html?error=google_auth_failed' }),
  async (req, res) => {
    try {
      // Generate JWT token for the authenticated user
      const token = jwt.sign(
        { userId: req.user._id, email: req.user.email, name: req.user.name },
        process.env.JWT_SECRET,
        { expiresIn: '24h' }
      );

      // Redirect to frontend with token and user data
      const redirectUrl = `http://localhost:8000?token=${token}&user=${encodeURIComponent(JSON.stringify({
        id: req.user._id,
        name: req.user.name,
        email: req.user.email
      }))}`;
      
      res.redirect(redirectUrl);
    } catch (error) {
      console.error('OAuth2 callback error:', error);
      res.redirect('/login.html?error=server_error');
    }
  }
);

// OAuth2 success endpoint (for frontend to verify)
router.get('/success', (req, res) => {
  if (req.user) {
    const token = jwt.sign(
      { userId: req.user._id, email: req.user.email, name: req.user.name },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'OAuth2 authentication successful',
      token,
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email
      }
    });
  } else {
    res.status(401).json({ message: 'Not authenticated' });
  }
});

// Logout endpoint
router.get('/logout', (req, res) => {
  req.logout((err) => {
    if (err) { return next(err); }
    res.redirect('http://localhost:8000');
  });
});

module.exports = router;
