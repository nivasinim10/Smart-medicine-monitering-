require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const {
  connectDatabase,
  closeDatabase
} = require('./config/database');

const { init } = require('./services/notify');
const { start } = require('./jobs/monitor');
const routes = require('./routes');
const error = require('./middleware/error');

const app = express();

// Security middleware
app.use(helmet());

// Read and validate allowed frontend origins
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

// CORS configuration
const corsOptions = {
  origin: (origin, callback) => {

    // Allow requests without an Origin header,
    // including ESP32 and server-to-server requests.
    if (!origin) {
      return callback(null, true);
    }

    // Allow only configured frontend origins.
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    console.warn(`CORS blocked origin: ${origin}`);

    return callback(
      new Error(`Origin not allowed by CORS: ${origin}`)
    );
  },

  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS'
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Device-Key'
  ],

  optionsSuccessStatus: 204
};

// Apply CORS middleware before API routes.
// This middleware also handles browser preflight requests.
app.use(cors(corsOptions));

// Request body parser
app.use(express.json({ limit: '12mb' }));

// API routes
app.use('/api/v1', routes);

// Error handling middleware
app.use(error);

const PORT = Number(process.env.PORT || 3000);

async function main() {

  if (
    !process.env.JWT_SECRET ||
    process.env.JWT_SECRET === 'YOUR_RANDOM_JWT_SECRET'
  ) {
    throw Error('JWT_SECRET is not configured');
  }

  if (allowedOrigins.length === 0) {
    throw Error('CORS_ORIGIN is not configured');
  }

  console.log('Allowed frontend origins:', allowedOrigins);

  await connectDatabase();

  init();

  app.listen(PORT, () => {
    console.log(
      `Smart Medicine Embedded Backend: http://localhost:${PORT}`
    );
  });

  start();
}

main().catch(error => {
  console.error('Startup failed:', error.message);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  await closeDatabase();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await closeDatabase();
  process.exit(0);
});
