import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { RevealLanding, RevealResponse } from '../../lib/api';

const getRevealLanding = vi.fn<(token: string) => Promise<RevealLanding>>();
const revealResults = vi.fn<(token: string) => Promise<RevealResponse>>();

vi.mock('../../lib/api', () => ({
  getRevealLanding: (t: string) => getRevealLanding(t),
  revealResults: (t: string) => revealResults(t),
}));

const { RevealPage } = await import('./RevealPage');

const TOKEN = 'a'.repeat(43);

const landing: RevealLanding = {
  status: 'ok',
  event: { name: 'Natal da Família', event_date: '2026-12-24', event_time: null, location: null, timezone: 'America/Fortaleza' },
  participant: { name: 'Maria', full_name: 'Maria Souza' },
  categories: [
    { name: 'Amigo Doce', icon: 'chocolate' },
    { name: 'Amigo Havaiana', icon: 'flip-flop' },
  ],
  has_revealed: false,
};

const reveal: RevealResponse = {
  status: 'ok',
  event: { ...landing.event, instructions: 'Traga embrulhado' },
  participant: { name: 'Maria' },
  first_revealed_at: '2026-12-01T10:00:00Z',
  results: [
    {
      category: 'Amigo Doce',
      icon: 'chocolate',
      description: null,
      instructions: null,
      min_value: null,
      max_value: null,
      recipient: { name: 'Pedro', full_name: 'Pedro Lima' },
      fields: [{ label: 'Chocolate favorito', value: 'Chocolate ao leite' }],
    },
    {
      category: 'Amigo Havaiana',
      icon: 'flip-flop',
      description: null,
      instructions: null,
      min_value: null,
      max_value: null,
      recipient: { name: 'Ana', full_name: 'Ana' },
      fields: [{ label: 'Numeração', value: '37/38' }],
    },
  ],
};

function renderAt(token = TOKEN) {
  const router = createMemoryRouter([{ path: '/reveal/:token', element: <RevealPage /> }], {
    initialEntries: [`/reveal/${token}`],
  });
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  getRevealLanding.mockReset();
  revealResults.mockReset();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
});

describe('RevealPage', () => {
  it('opening the link shows the welcome screen without requesting or rendering results', async () => {
    getRevealLanding.mockResolvedValue(landing);
    renderAt();
    expect(await screen.findByText('Olá, Maria!')).toBeInTheDocument();
    expect(screen.getAllByText(/Amigo Doce/).length).toBeGreaterThan(0);
    expect(getRevealLanding).toHaveBeenCalledWith(TOKEN);
    expect(revealResults).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Pedro');
  });

  it('requests results only after the explicit reveal action', async () => {
    getRevealLanding.mockResolvedValue(landing);
    revealResults.mockResolvedValue(reveal);
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Revelar meu sorteio' }));
    expect(revealResults).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Pedro')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Chocolate ao leite')).toBeInTheDocument();
    expect(screen.getByText(/guardar o segredo/)).toBeInTheDocument();
  });

  it('first revelation plays the celebration', async () => {
    getRevealLanding.mockResolvedValue(landing);
    revealResults.mockResolvedValue(reveal);
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Revelar meu sorteio' }));
    expect(await screen.findByText(/Surpresa revelada, Maria!/)).toBeInTheDocument();
  });

  it('reopening after a previous revelation goes straight to the results, without animation', async () => {
    getRevealLanding.mockResolvedValue({ ...landing, has_revealed: true } as RevealLanding);
    revealResults.mockResolvedValue(reveal);
    renderAt();
    expect(await screen.findByText('Pedro')).toBeInTheDocument();
    expect(screen.getByText('Seu resultado, Maria')).toBeInTheDocument();
    expect(screen.queryByText(/Surpresa revelada/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revelar meu sorteio' })).not.toBeInTheDocument();
    expect(revealResults).toHaveBeenCalledTimes(1);
  });

  it('shows a friendly message for invalid links', async () => {
    getRevealLanding.mockResolvedValue({ status: 'invalid' });
    renderAt('bad');
    expect(await screen.findByText('Link inválido')).toBeInTheDocument();
  });

  it('shows a friendly message for revoked links, also when revoked between landing and reveal', async () => {
    getRevealLanding.mockResolvedValue(landing);
    revealResults.mockResolvedValue({ status: 'revoked' });
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Revelar meu sorteio' }));
    await waitFor(() => expect(screen.getByText('Este link foi substituído')).toBeInTheDocument());
    expect(document.body.textContent).not.toContain('Pedro');
  });
});
