// MongoDB connection helper. connectDB is called once by server.js (and by test helpers).
import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

// Listeners are registered once at import so repeated connects do not duplicate them.
mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('error', (error) => logger.error('MongoDB error', error.message));

export async function connectDB(uri) {
  mongoose.set('strictQuery', true);
  // Fail in ~10s instead of Mongoose's 30s default, so a wrong URI shows up fast.
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
}

export async function disconnectDB() {
  await mongoose.connection.close();
}
