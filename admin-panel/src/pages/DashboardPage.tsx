import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Car,
  CheckCircle2,
  Clock,
  Navigation,
  Users,
  XCircle,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { adminService } from '../services/adminService';
import {
  AdminNotification,
  DashboardStats,
  DriverModel,
  RideModel,
  UserModel,
} from '../types/dharride';
import { ErrorState, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [customers, setCustomers] = useState<UserModel[]>([]);
  const [drivers, setDrivers] = useState<DriverModel[]>([]);
  const [rides, setRides] = useState<RideModel[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, c, d, r, n] = await Promise.all([
        adminService.getDashboardStats(),
        adminService.getCustomers(),
        adminService.getDrivers(),
        adminService.getRides(),
        adminService.getNotifications(),
      ]);
      setStats(s);
      setCustomers(c);
      setDrivers(d);
      setRides(r);
      setNotifications(n);
    } catch (err) {
      setStats(null);
      setCustomers([]);
      setDrivers([]);
      setRides([]);
      setNotifications([]);
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 bg-gray-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="h-24 bg-white rounded-2xl border border-gray-200 animate-pulse" />
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-gray-200">
          <TableSkeleton rows={4} />
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return <ErrorState message={error || 'Unable to load dashboard'} onRetry={loadData} />;
  }

  const overviewCards = [
    { label: 'Total Customers', value: stats.totalCustomers, icon: Users, accent: 'bg-blue-50 text-blue-700' },
    { label: 'Total Drivers', value: stats.totalDrivers, icon: Car, accent: 'bg-[#FFF8E1] text-[#111111]' },
    { label: 'Pending Verifications', value: stats.pendingDrivers, icon: Clock, accent: 'bg-amber-50 text-amber-700', route: '/drivers' },
    { label: 'Approved Drivers', value: stats.approvedDrivers, icon: CheckCircle2, accent: 'bg-emerald-50 text-emerald-700' },
    { label: 'Rejected Drivers', value: stats.rejectedDrivers, icon: XCircle, accent: 'bg-red-50 text-red-700' },
    { label: 'Total Rides', value: stats.totalRides, icon: Navigation, accent: 'bg-gray-100 text-[#111111]' },
    { label: 'Active Rides', value: stats.activeRides, icon: Activity, accent: 'bg-indigo-50 text-indigo-700' },
    { label: 'Completed Rides', value: stats.completedRides, icon: CheckCircle2, accent: 'bg-emerald-50 text-emerald-700' },
    { label: 'Cancelled Rides', value: stats.cancelledRides, icon: XCircle, accent: 'bg-red-50 text-red-700' },
  ];

  const rideChartData = [
    { name: 'Active', count: stats.activeRides },
    { name: 'Completed', count: stats.completedRides },
    { name: 'Cancelled', count: stats.cancelledRides },
  ];

  const driverPieData = [
    { name: 'Approved', value: stats.approvedDrivers, color: '#10B981' },
    { name: 'Pending', value: stats.pendingDrivers, color: '#FFC107' },
    { name: 'Rejected', value: stats.rejectedDrivers, color: '#EF4444' },
  ].filter((d) => d.value > 0);

  const pendingDrivers = drivers.filter((d) => d.verificationStatus === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-black text-[#111111]">Platform Overview</h1>
          <p className="text-xs text-gray-500">
            DharRide Dharashiv Network • Zero-Commission Model (₹{stats.totalDriverFareVolume} direct driver volume)
          </p>
        </div>
        <button
          onClick={loadData}
          className="self-start px-3.5 py-1.5 text-xs font-bold rounded-xl border border-gray-200 bg-white hover:bg-gray-50"
        >
          Refresh Metrics
        </button>
      </div>

      {/* 9 Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {overviewCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              onClick={() => card.route && navigate(card.route)}
              className={`bg-white p-4 rounded-2xl border border-gray-200 flex flex-col justify-between ${
                card.route ? 'cursor-pointer hover:border-[#FFC107] transition' : ''
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                {card.route && <ArrowUpRight className="w-4 h-4 text-gray-400" />}
              </div>
              <div>
                <div className="text-2xl font-black text-[#111111]">{card.value}</div>
                <div className="text-[11px] font-semibold text-gray-500 mt-0.5">{card.label}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200">
          <h2 className="text-sm font-bold text-[#111111] mb-1">Ride Activity Breakdown</h2>
          <p className="text-xs text-gray-500 mb-4">Current ride distribution by status</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rideChartData}>
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#FFC107" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-gray-200">
          <h2 className="text-sm font-bold text-[#111111] mb-1">Driver KYC Status</h2>
          <p className="text-xs text-gray-500 mb-4">Verification pipeline health</p>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={driverPieData} dataKey="value" nameKey="name" innerRadius={42} outerRadius={70} paddingAngle={4}>
                  {driverPieData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-4 text-xs mt-1">
            {driverPieData.map((d) => (
              <div key={d.name} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                <span className="font-semibold text-gray-700">{d.name} ({d.value})</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Pending Verifications & Important Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#111111]">Pending Verification Requests</h2>
            <button
              onClick={() => navigate('/drivers')}
              className="text-xs font-bold text-[#111111] underline"
            >
              Review All
            </button>
          </div>
          {pendingDrivers.length === 0 ? (
            <p className="text-xs text-gray-500 py-6 text-center">No pending driver verifications.</p>
          ) : (
            <div className="space-y-3">
              {pendingDrivers.map((d) => (
                <div key={d.id} className="flex items-center justify-between p-3 rounded-xl bg-[#FFF8E1]/60 border border-[#FFC107]/40">
                  <div>
                    <div className="text-sm font-bold text-[#111111]">{d.name}</div>
                    <div className="text-xs text-gray-600">{d.autoNumber} • +91 {d.phone}</div>
                  </div>
                  <button
                    onClick={() => navigate('/drivers')}
                    className="px-3 py-1.5 rounded-lg bg-[#111111] text-[#FFC107] text-xs font-bold"
                  >
                    Inspect KYC
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#111111]">Important Alerts</h2>
            <button
              onClick={() => navigate('/notifications')}
              className="text-xs font-bold text-[#111111] underline"
            >
              View All
            </button>
          </div>
          <div className="space-y-2.5">
            {notifications.slice(0, 3).map((n) => (
              <div key={n.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 border border-gray-100">
                <AlertTriangle className="w-4 h-4 text-[#FFC107] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#111111]">{n.title}</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">{n.message}</div>
                </div>
                <span className="text-[10px] text-gray-400 shrink-0">{n.timestamp}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Registrations & Recent Rides */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <h2 className="text-sm font-bold text-[#111111] mb-3">Recent Registrations</h2>
          <div className="divide-y divide-gray-100">
            {[...customers.slice(0, 2), ...drivers.slice(0, 2)].map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-[#111111]">{item.name}</div>
                  <div className="text-gray-500">+91 {item.phone} • {item.createdAt}</div>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-gray-100 font-semibold text-gray-700 capitalize">
                  {'autoNumber' in item ? 'Driver' : 'Customer'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#111111]">Recent Ride Activity</h2>
            <button onClick={() => navigate('/rides')} className="text-xs font-bold underline">
              All Rides
            </button>
          </div>
          <div className="divide-y divide-gray-100">
            {rides.slice(0, 4).map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-[#111111] truncate">
                    {r.id}: {r.pickup.placeName} → {r.destination.placeName}
                  </div>
                  <div className="text-gray-500">
                    {r.customerName} • ₹{r.finalFare ?? r.suggestedFare}
                  </div>
                </div>
                <StatusBadge status={r.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

