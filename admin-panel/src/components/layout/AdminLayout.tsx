import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Car,
  ChevronLeft,
  ChevronRight,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  Navigation,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { adminService } from '../../services/adminService';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/drivers', label: 'Drivers & KYC', icon: Car },
  { to: '/rides', label: 'Rides', icon: Navigation },
  { to: '/ratings-reviews', label: 'Ratings & Reviews', icon: Star },
  { to: '/support', label: 'Feedback & Support', icon: MessageSquareWarning },
  { to: '/backup-reports', label: 'Data Backup & Reports', icon: Database },
  { to: '/app-updates', label: 'App Update Management', icon: Smartphone },
  { to: '/notification-management', label: 'Notification Management', icon: Send },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/account-settings', label: 'Account Settings', icon: UserCog },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const AdminLayout: React.FC = () => {
  const { admin, isLiveBackend, forbiddenNotice, clearForbiddenNotice, logout } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    adminService
      .getNotifications(controller.signal)
      .then((list) => {
        if (active) {
          setUnreadCount(list.filter((n) => !n.isRead).length);
        }
      })
      .catch(() => {
        if (active) setUnreadCount(0);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#111111] text-white">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 h-16 border-b border-white/10">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-9 h-9 rounded-xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-lg shrink-0">
            D
          </div>
          {!collapsed && (
            <div className="leading-tight">
              <div className="font-black text-base tracking-tight text-white">DharRide</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#FFC107]">
                Admin Portal
              </div>
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-gray-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 px-2.5 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  isActive
                    ? 'bg-[#FFC107] text-[#111111] shadow-sm'
                    : 'text-gray-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon className="w-4.5 h-4.5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {!collapsed && item.to === '/notifications' && unreadCount > 0 && (
                <span className="ml-auto px-1.5 py-0.5 text-[10px] font-black rounded-full bg-red-500 text-white">
                  {unreadCount}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Admin Footer */}
      <div className="p-3 border-t border-white/10">
        {!collapsed && (
          <div className="flex items-center gap-2.5 px-2 py-2 mb-2 rounded-xl bg-white/5">
            <div className="w-8 h-8 rounded-full bg-[#FFC107]/20 text-[#FFC107] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{admin?.name}</div>
              <div className="text-[11px] text-gray-400 truncate">{admin?.phone}</div>
            </div>
          </div>
        )}
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-red-300 hover:bg-red-500/15 hover:text-red-200 transition"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Log Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FA]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full z-10">{SidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-gray-200 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-gray-200 text-[#111111]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  isLiveBackend
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-[#FFF8E1] text-[#111111] border-[#FFC107]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isLiveBackend ? 'bg-emerald-500' : 'bg-[#FFC107]'
                  }`}
                />
                {isLiveBackend ? 'Live Backend Connected' : 'Standalone Demo Adapter (No Backend URL)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/notifications')}
              className="relative p-2 rounded-xl border border-gray-200 hover:bg-gray-50 transition"
              title="Notifications"
            >
              <Bell className="w-4.5 h-4.5 text-[#111111]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-gray-200">
              <span className="text-xs font-bold text-[#111111]">{admin?.name}</span>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-[#111111] text-[#FFC107] rounded-md">
                ADMIN
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {forbiddenNotice && (
            <div
              role="alert"
              className="mb-4 p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start justify-between gap-3 text-xs text-red-800 font-semibold"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{forbiddenNotice}</span>
              </div>
              <button
                type="button"
                onClick={clearForbiddenNotice}
                className="text-red-500 hover:text-red-800 shrink-0"
                aria-label="Dismiss access denied notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
};

