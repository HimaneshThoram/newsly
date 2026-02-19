const express = require('express');
const cors = require('cors');
const session = require('express-session');
require('dotenv').config();

// Import routes and middleware
const connectDB = require('./config/database');
const passport = require('./config/passport');
const authRoutes = require('./routes/auth');
const oauthRoutes = require('./routes/oauth');
const savedRoutes = require('./routes/saved');

const app = express();
const PORT = process.env.PORT || 3000;

const path = require('path');
const fs = require('fs');
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

// Connect to database
connectDB();

// Middleware
app.use(cors({
  // Allow frontend served from this backend (port 3000) and common local hosts
  origin: ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:8000', 'http://127.0.0.1:8000', 'http://localhost:5500', 'http://127.0.0.1:5500'],
  credentials: true
}));

app.use(express.json());

// Ensure CORS headers for all responses (robust fallback)
app.use((req, res, next) => {
  const origin = req.headers.origin || '*';
  res.header('Access-Control-Allow-Origin', origin);
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Session middleware for OAuth2
app.use(session({
  secret: process.env.SESSION_SECRET || 'fallback-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false } // Set to true in production with HTTPS
}));

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());

// Log frontend path for debugging
console.log('Frontend directory:', FRONTEND_DIR, 'exists=', fs.existsSync(FRONTEND_DIR));
// API Keys
const GNEWS_API_KEY = "c0436ae1180ae324e82f6a9fd0aed5c5";
const GEMINI_API_KEY = "AIzaSyAYoIvCNlPSMWDIDbYixU4bAZu3V16eW-g";

const fetch = global.fetch;

// Routes (register API routes before static so API paths aren't captured by the SPA fallback)
app.use('/api', authRoutes);
app.use('/auth', oauthRoutes);
// Saved items persistence (simple JSON file storage)
app.use('/saved', savedRoutes);

/* --------------------------------------------
   NEWS API ROUTE
---------------------------------------------*/
app.get("/news", async (req, res) => {
  try {
    const url = `https://gnews.io/api/v4/top-headlines?category=general&lang=en&country=in&token=${GNEWS_API_KEY}`;
    console.log("Fetching:", url);

    const response = await fetch(url);
    const data = await response.json();
    console.log("API Response:", data);

    if (!data || !data.articles || !Array.isArray(data.articles) || data.articles.length === 0) {
      console.warn('GNews returned no articles or unexpected response; returning fallback samples.');
      const sample = [
        {
          url: 'https://example.com/article-1',
          title: 'Sample: Local demo article 1',
          description: 'This is a sample article used when the external news API is unavailable.',
          source: { name: 'Local Demo' },
          publishedAt: new Date().toISOString(),
          image: 'https://picsum.photos/seed/demo1/900/600'
        },
        {
          url: 'https://example.com/article-2',
          title: 'Sample: Local demo article 2',
          description: 'Second sample article to populate the demo feed.',
          source: { name: 'Local Demo' },
          publishedAt: new Date().toISOString(),
          image: 'https://picsum.photos/seed/demo2/900/600'
        }
      ];

      return res.json(sample);
    }

    res.json(data.articles);
  } catch (err) {
    console.error("Server error:", err);
    const fallback = [
      {
        url: 'https://example.com/article-1',
        title: 'Sample: Local fallback article 1',
        description: 'This is a fallback article returned after a server error.',
        source: { name: 'Local Fallback' },
        publishedAt: new Date().toISOString(),
        image: 'https://picsum.photos/seed/fallback1/900/600'
      },
      {
        url: 'https://example.com/article-2',
        title: 'Sample: Local fallback article 2',
        description: 'Another fallback article for local testing.',
        source: { name: 'Local Fallback' },
        publishedAt: new Date().toISOString(),
        image: 'https://picsum.photos/seed/fallback2/900/600'
      }
    ];
    res.json(fallback);
  }
});

/* --------------------------------------------
   AI SUMMARIZATION ROUTE — Gemini (In Development)
---------------------------------------------*/
app.post("/summarize", async (req, res) => {
  try {
    const { text } = req.body;

    if (!text || text.trim().length === 0) {
      return res.status(400).json({ error: "No text provided" });
    }

    const url = `https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `Summarize this news article in 2-3 concise sentences:\n\n${text}`
          }]
        }]
      })
    });

    const data = await response.json();
    console.log("Gemini Response:", JSON.stringify(data, null, 2));

    const summary = data.candidates?.[0]?.content?.parts?.[0]?.text || "Summary unavailable";

    res.json({ summary: summary.trim() });

  } catch (err) {
    console.error("Summarization error:", err);
    res.status(500).json({
      error: "AI summary failed - In Development",
      details: err.message
    });
  }
});

// Serve frontend static files from the frontend directory (index.html will be served at root)
app.use(express.static(FRONTEND_DIR, { index: 'index.html' }));

// Explicit root handler (helps when static middleware doesn't match for some setups)
app.get('/', (req, res) => {
  const indexPath = path.join(FRONTEND_DIR, 'index.html');
  if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  res.status(404).send('Frontend index.html not found');
});

// Fallback for SPA routes: return index.html for any GET not handled above
app.get('*', (req, res) => {
  const indexPath = path.join(FRONTEND_DIR, 'index.html');
  if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  res.status(404).send('Frontend index.html not found');
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'Server is running',
    timestamp: new Date().toISOString()
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`✅ News API ready at: http://localhost:${PORT}/news`);
});
