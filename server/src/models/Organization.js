// A tenant. Every other tenant-owned document points at an Organization via orgId.
import mongoose from 'mongoose';

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  },
  { timestamps: true },
);

export const Organization = mongoose.model('Organization', organizationSchema);
