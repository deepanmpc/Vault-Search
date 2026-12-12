// Search page: debounce, states, URL sync, stale-request abort, similar banner.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as assetsApi from '../api/assets.js';
import * as searchApi from '../api/search.js';
import Search from '../pages/Search.jsx';
import { apiError } from './helpers/mocks.js';
import { renderApp } from './helpers/renderWithProviders.jsx';

vi.mock('../api/assets.js', () => ({ stats: vi.fn(), get: vi.fn() }));
vi.mock('../api/search.js', () => ({
  search: vi.fn(),
  similar: vi.fn(),
  isCancel: (error) => error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError',
}));

const docResult = {
  assetId: 'a1',
  type: 'document',
  title: 'Invoice for March',
  tags: ['finance'],
  snippet: 'Payment is due in 30 days.',
  score: 0.032,
  matchedBy: ['semantic-text', 'keyword'],
  thumbnailUrl: null,
  createdAt: '2026-01-05T10:00:00.000Z',
};

const found = (results, total) => ({
  query: 'invoice',
  tookMs: 42,
  total: total ?? results.length,
  results,
});

// Shows the current search string so a test can prove the URL was rewritten.
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location-search">{location.search}</p>;
}

function renderSearch(route = '/') {
  assetsApi.stats.mockResolvedValue({
    byType: { document: 1, image: 0, note: 0 },
    byStatus: { ready: 1 },
    total: 1,
  });
  return renderApp(
    <>
      <LocationProbe />
      <Routes>
        <Route path="/" element={<Search />} />
        <Route path="/search" element={<Search />} />
        <Route path="/assets/:id" element={<p>Asset detail</p>} />
        <Route path="/library" element={<p>Library page</p>} />
      </Routes>
    </>,
    { route },
  );
}

describe('Search page', () => {
  it('debounces typing and then shows results', async () => {
    const user = userEvent.setup();
    searchApi.search.mockResolvedValue(found([docResult]));
    renderSearch('/');

    const box = screen.getByLabelText(/search your vault/i);
    await user.type(box, 'invoice');
    // Still inside the 350 ms debounce window: no request may have fired yet.
    expect(searchApi.search).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(searchApi.search).toHaveBeenCalledWith(expect.objectContaining({ q: 'invoice' })),
    );
    expect(await screen.findByText('Invoice for March')).toBeInTheDocument();
    expect(screen.getByRole('status').textContent).toContain('1 result in 42 ms');
  });

  it('shows loading, then an empty state when nothing matches', async () => {
    let resolveSearch;
    searchApi.search.mockReturnValue(
      new Promise((resolve) => {
        resolveSearch = resolve;
      }),
    );
    renderSearch('/?q=nothing-matches');
    expect(screen.getAllByText(/searching/i).length).toBeGreaterThan(0);
    resolveSearch(found([]));
    expect(await screen.findByText('No matches')).toBeInTheDocument();
  });

  it('shows an error state with a retry button', async () => {
    searchApi.search
      .mockRejectedValueOnce(
        apiError({ status: 0, code: 'NETWORK_ERROR', message: 'Cannot reach the server.' }),
      )
      .mockResolvedValue(found([docResult]));
    renderSearch('/?q=invoice');
    expect(await screen.findByText('Cannot reach the server.')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Invoice for March')).toBeInTheDocument();
  });

  it('ignores a stale response that arrives after a newer one', async () => {
    const resolvers = [];
    searchApi.search.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
    renderSearch('/?q=first');

    await waitFor(() => expect(searchApi.search).toHaveBeenCalledTimes(1));
    resolvers[0](found([{ ...docResult, title: 'First answer' }], 1));
    expect(await screen.findByText('First answer')).toBeInTheDocument();

    // A second, slower request starts; its answer must win when it lands.
    const box = screen.getByLabelText(/search your vault/i);
    const user = userEvent.setup();
    await user.clear(box);
    await user.type(box, 'second');
    await waitFor(() => expect(searchApi.search).toHaveBeenCalledTimes(2));
    resolvers[1](found([{ ...docResult, title: 'Second answer' }], 1));
    expect(await screen.findByText('Second answer')).toBeInTheDocument();
    expect(screen.queryByText('First answer')).not.toBeInTheDocument();
  });

  it('runs a find-similar search and shows the banner', async () => {
    searchApi.similar.mockResolvedValue(
      found([{ ...docResult, assetId: 'a2', title: 'April invoice' }]),
    );
    assetsApi.get.mockResolvedValue({ id: 'a1', title: 'March invoice' });
    renderSearch('/?similar=a1');

    expect(await screen.findByText('Similar to:')).toBeInTheDocument();
    expect(await screen.findByText('March invoice')).toBeInTheDocument();
    expect(await screen.findByText('April invoice')).toBeInTheDocument();
    expect(searchApi.similar).toHaveBeenCalledWith('a1', 20);
  });

  it('keeps filters out of similar mode (no type chips)', async () => {
    searchApi.similar.mockResolvedValue(found([]));
    assetsApi.get.mockResolvedValue({ id: 'a1', title: 'March invoice' });
    renderSearch('/?similar=a1');
    await screen.findByText('Similar to:');
    expect(screen.queryByRole('group', { name: /filter by type/i })).not.toBeInTheDocument();
  });

  it('syncs the query to the URL after the debounce settles', async () => {
    const user = userEvent.setup();
    searchApi.search.mockResolvedValue(found([]));
    renderSearch('/');
    const box = screen.getByLabelText(/search your vault/i);
    await user.type(box, 'invoice');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).toHaveTextContent('q=invoice'),
    );
    await waitFor(() =>
      expect(searchApi.search).toHaveBeenCalledWith(expect.objectContaining({ q: 'invoice' })),
    );
  });
});
