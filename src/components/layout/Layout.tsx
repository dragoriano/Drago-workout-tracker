import React from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Dumbbell, BarChart3, Home, Trophy, Settings } from 'lucide-react';
import { cn } from '../../utils/cn';

export function Layout() {
  return (
    <div className="flex h-[100dvh] w-full justify-center bg-transparent text-content">
      {/* Mobile-First App Shell with Transparent Canvas so Liquid Mesh Blurs Through */}
      <div className="relative flex h-full w-full max-w-[460px] flex-col bg-transparent sm:border-x sm:border-content/10 sm:shadow-2xl">
        <main className="flex-1 overflow-y-auto overscroll-y-contain pb-32">
          <Outlet />
        </main>

        {/* Persistent iOS 26 Crystal Refractive Liquid Glass Bottom Capsule */}
        <nav
          aria-label="Primary navigation"
          className="liquid-glass-dock fixed bottom-[max(0.875rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-1.25rem)] max-w-[436px] -translate-x-1/2 items-center justify-between gap-0.5 rounded-full p-1.5"
        >
          <BottomNavItem to="/workouts" icon={Dumbbell} label="Workouts" />
          <BottomNavItem to="/stats" icon={BarChart3} label="Stats" />
          <BottomNavItem to="/" icon={Home} label="Home" end />
          <BottomNavItem to="/goals" icon={Trophy} label="Goals" />
          <BottomNavItem to="/settings" icon={Settings} label="Settings" />
        </nav>
      </div>
    </div>
  );
}

function BottomNavItem({
  to,
  icon: Icon,
  label,
  end = false,
}: {
  to: string;
  icon: React.ElementType;
  label: string;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className="relative flex min-h-[52px] flex-1 flex-col items-center justify-center rounded-full py-1.5 text-[10px] font-bold transition-transform active:scale-95"
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="bottom-nav-liquid-pill"
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="liquid-nav-active-pill pointer-events-none absolute inset-0 rounded-full"
            />
          )}
          <span
            className={cn(
              'relative z-10 flex flex-col items-center justify-center gap-0.5 transition-colors',
              isActive
                ? 'text-slate-900 dark:text-white dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]'
                : 'text-slate-700/85 hover:text-slate-950 dark:text-white/75 dark:hover:text-white dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]',
            )}
          >
            <Icon size={20} strokeWidth={isActive ? 2.4 : 2.1} />
            <span className="leading-none tracking-wide">{label}</span>
          </span>
        </>
      )}
    </NavLink>
  );
}
