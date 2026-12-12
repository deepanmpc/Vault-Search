// UploadDropzone: client-side rejection, accepted files, progress states.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import * as assetsApi from '../api/assets.js';
import { UploadDropzone } from '../components/UploadDropzone.jsx';

vi.mock('../api/assets.js', () => ({ upload: vi.fn() }));

const upload = assetsApi.upload;

function makeFile(name, type, size = 1024) {
  const file = new File(['x'.repeat(Math.min(size, 4096))], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function input() {
  return document.querySelector('input[type="file"]');
}

describe('UploadDropzone', () => {
  it('rejects an unsupported extension without calling the API', async () => {
    const user = userEvent.setup();
    render(<UploadDropzone />);
    // user-event respects the accept attribute, so drop the filter to test the rule itself.
    input().removeAttribute('accept');
    await user.upload(input(), makeFile('malware.png.exe', 'image/png'));
    expect(await screen.findByText(/is not a supported type/)).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects a file whose MIME type does not match its extension', async () => {
    const user = userEvent.setup();
    render(<UploadDropzone />);
    await user.upload(input(), makeFile('photo.png', 'application/pdf'));
    expect(await screen.findByText(/type that does not match its extension/)).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects a file over the 10 MB limit', async () => {
    const user = userEvent.setup();
    render(<UploadDropzone />);
    await user.upload(input(), makeFile('big.pdf', 'application/pdf', 11 * 1024 * 1024));
    expect(await screen.findByText(/the limit is 10 MB/)).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads a valid file and reports progress, then done', async () => {
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    upload.mockImplementation(async (_file, _meta, onProgress) => {
      onProgress(40);
      onProgress(100);
      return { id: 'a1', title: 'notes.pdf' };
    });
    render(<UploadDropzone onUploaded={onUploaded} />);
    await user.upload(input(), makeFile('notes.pdf', 'application/pdf'));
    expect(await screen.findByText('Uploaded')).toBeInTheDocument();
    expect(onUploaded).toHaveBeenCalledWith({ id: 'a1', title: 'notes.pdf' });
    expect(screen.getByRole('list', { name: /upload queue/i })).toBeInTheDocument();
  });

  it('shows the server error message when an upload fails', async () => {
    const user = userEvent.setup();
    upload.mockRejectedValue(Object.assign(new Error('File type not allowed'), { status: 415 }));
    render(<UploadDropzone />);
    await user.upload(input(), makeFile('notes.pdf', 'application/pdf'));
    expect(await screen.findByText('File type not allowed')).toBeInTheDocument();
  });

  it('uploads files one at a time, in order', async () => {
    const user = userEvent.setup();
    const order = [];
    let releaseFirst;
    const gate = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    upload.mockImplementation(async (file) => {
      order.push(file.name);
      if (file.name === 'one.txt') await gate;
      return { id: file.name };
    });
    render(<UploadDropzone />);
    await user.upload(input(), [
      makeFile('one.txt', 'text/plain'),
      makeFile('two.txt', 'text/plain'),
    ]);
    await waitFor(() => expect(order).toEqual(['one.txt']));
    releaseFirst();
    await waitFor(() => expect(order).toEqual(['one.txt', 'two.txt']));
    expect(await screen.findAllByText('Uploaded')).toHaveLength(2);
  });
});
