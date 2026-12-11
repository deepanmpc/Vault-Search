// One vector row: either a text chunk (384-d) or an image (512-d).
// The text index below also powers the keyword leg of hybrid search.
import mongoose from 'mongoose';

const embeddingSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    assetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Asset', required: true },
    modality: { type: String, enum: ['text', 'image'], required: true },
    model: { type: String, required: true },
    dim: { type: Number, required: true },
    chunkIndex: { type: Number, default: 0 },
    text: { type: String },
    // L2-normalised, so cosine similarity is a plain dot product later.
    vector: { type: [Number], required: true },
  },
  { timestamps: true },
);

embeddingSchema.index({ orgId: 1, modality: 1 });
embeddingSchema.index({ assetId: 1 });
embeddingSchema.index({ text: 'text' });

export const Embedding = mongoose.model('Embedding', embeddingSchema);
