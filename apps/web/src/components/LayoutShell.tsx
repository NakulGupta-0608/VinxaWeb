import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Brain, Handshake, LayoutDashboard, LogOut, Mic, Settings } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { StatusBadge } from './StatusBadge';

export function LayoutShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
                <Mic className="h-5 w-5" />
              </div>
              <div>
                <span className="text-lg font-bold tracking-tight text-white">MeetScribe AI</span>
                <p className="text-xs text-slate-400">Real-Time Meeting Intelligence</p>
              </div>
            </Link>

            {user && (
              <nav className="flex items-center gap-1">
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : 'text-slate-300 hover:bg-slate-900'
                    }`
                  }
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  Dashboard
                </NavLink>
                <NavLink
                  to="/promises"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : 'text-slate-300 hover:bg-slate-900'
                    }`
                  }
                >
                  <Handshake className="h-3.5 w-3.5" />
                  Promises
                </NavLink>
                <NavLink
                  to="/memory"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : 'text-slate-300 hover:bg-slate-900'
                    }`
                  }
                >
                  <Brain className="h-3.5 w-3.5" />
                  Memory
                </NavLink>
                <NavLink
                  to="/settings"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : 'text-slate-300 hover:bg-slate-900'
                    }`
                  }
                >
                  <Settings className="h-3.5 w-3.5" />
                  Integrations
                </NavLink>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-3">
            <StatusBadge label="Phase 7: Integrations & Hardening" variant="ok" />
            {user && (
              <>
                <span className="hidden text-xs text-slate-300 md:inline">{user.email}</span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
