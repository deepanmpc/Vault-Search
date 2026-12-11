// One stored thing: a document, an image or a note. Every query must include orgId.
import mongoose from 'mongoose';

const assetSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['document', 'image', 'note'], required: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    tags: {
      type: [String],
      default: [],
      // Storage-level normalisation is a second guard behind the zod validator.
      set: (tags) => tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean),
    },

    // Upload metadata. Absent for notes.
    originalName: { type: String },
    mimeType: { type: String },
    sizeBytes: { type: Number },
    storagePath: { type: String }, // relative to UPLOAD_DIR, never sent to clients
    thumbnailPath: { type: String },

    noteContent: { type: String, maxlength: 20000 },

    status: {
      type: String,
      enum: ['pending', 'processing', 'ready', 'failed'],
      default: 'pending',
    },
    errorMessage: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    chunkCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// Every list and search starts with orgId, so it leads each compound index.
assetSchema.index({ orgId: 1, createdAt: -1 });
assetSchema.index({ orgId: 1, type: 1 });
assetSchema.index({ orgId: 1, tags: 1 });
assetSchema.index({ orgId: 1, status: 1 });

export const Asset = mongoose.model('Asset', assetSchema);
