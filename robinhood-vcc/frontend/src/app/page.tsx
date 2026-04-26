"use client";

import { useEffect, useState, useCallback, useMemo } from 'react';
import { usePlaidLink } from 'react-plaid-link';
import axios from 'axios';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { RefreshCw, DollarSign, Activity, PieChart as PieIcon, Briefcase, ChevronUp, ChevronDown, Search } from 'lucide-react';

const API_URL = 'http://localhost:8080/api';
const ALL_ACCOUNTS_ID = '__all__';

function formatOSI(osi: string) {
  if (osi.length < 18) return osi;
  const match = osi.match(/^([A-Z]+)(\d{6})([CP])(\d{8})$/);
  if (match) {
    const [_, sym, date, type, strikeStr] = match;
    const year = date.substring(0, 2);
    const month = date.substring(2, 4);
    const day = date.substring(4, 6);
    const strike = parseInt(strikeStr, 10) / 1000;
    return `${sym} ${month}/${day}/${year} $${strike} ${type}`;
  }
  return osi;
}

export default function Home() {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [isLinked, setIsLinked] = useState<boolean>(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [targetAccount, setTargetAccount] = useState<string | null>(null);
  const [showAccountPicker, setShowAccountPicker] = useState<boolean>(false);
  
  const [portfolioData, setPortfolioData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'equities' | 'options'>('dashboard');
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'gain_loss_percent', direction: 'desc' });
  const [searchQuery, setSearchQuery] = useState('');

  const fetchAccounts = async () => {
    try {
      const res = await axios.get(`${API_URL}/accounts`);
      setAccounts(res.data.accounts);
    } catch (e) {
      console.error('Error fetching accounts', e);
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const statusRes = await axios.get(`${API_URL}/status`);
        if (statusRes.data.is_linked) {
          setIsLinked(true);
          fetchAccounts();
          if (statusRes.data.target_account) {
            setTargetAccount(statusRes.data.target_account);
          } else {
            setShowAccountPicker(true);
          }
        } else {
          fetchToken();
        }
      } catch (e) {
        console.error('Error checking status', e);
        fetchToken();
      }
    };

    const fetchToken = async () => {
      try {
        const res = await axios.post(`${API_URL}/create_link_token`);
        setLinkToken(res.data.link_token);
      } catch (e) {
        console.error('Error fetching link token', e);
      }
    };
    init();
  }, []);

  const onSuccess = useCallback(async (public_token: string, metadata: any) => {
    try {
      await axios.post(`${API_URL}/set_access_token`, { public_token });
      setIsLinked(true);
      fetchAccounts();
    } catch (e) {
      console.error('Error exchanging token', e);
    }
  }, []);

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess,
  });

  const selectAccount = async (account_id: string) => {
    try {
      await axios.post(`${API_URL}/set_target_account`, { account_id });
      setTargetAccount(account_id);
      setShowAccountPicker(false);
    } catch (e) {
      console.error('Error setting account', e);
    }
  };

  const fetchPortfolio = async (force: boolean = false) => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/portfolio${force ? '?force=true' : ''}`);
      setPortfolioData(res.data);
    } catch (e) {
      console.error('Error fetching portfolio', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (targetAccount) {
      fetchPortfolio();
      const interval = setInterval(() => {
        fetchPortfolio();
      }, 60000);
      return () => clearInterval(interval);
    }
  }, [targetAccount]);

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'desc';
    if (sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setSortConfig({ key, direction });
  };

  const sortedHoldings = useMemo(() => {
    if (!portfolioData || !portfolioData.holdings) return [];
    const sortableItems = [...portfolioData.holdings];
    sortableItems.sort((a, b) => {
      if (a[sortConfig.key] < b[sortConfig.key]) {
        return sortConfig.direction === 'asc' ? -1 : 1;
      }
      if (a[sortConfig.key] > b[sortConfig.key]) {
        return sortConfig.direction === 'asc' ? 1 : -1;
      }
      return 0;
    });
    return sortableItems;
  }, [portfolioData, sortConfig]);

  const selectedAccount = useMemo(
    () => {
      if (targetAccount === ALL_ACCOUNTS_ID) {
        return {
          account_id: ALL_ACCOUNTS_ID,
          name: 'All Accounts',
          subtype: `${accounts.length} linked`,
          mask: 'ALL',
          balances: {
            available: accounts.reduce((sum, acc) => sum + (acc.balances.available || 0), 0),
          },
        };
      }

      return accounts.find((acc) => acc.account_id === targetAccount) ?? null;
    },
    [accounts, targetAccount]
  );

  if (!isLinked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-900 text-white">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-6">Robinhood Visual Command Center</h1>
          <button 
            onClick={() => open()} 
            disabled={!ready}
            className="bg-green-500 hover:bg-green-600 px-6 py-3 rounded-lg font-medium text-lg disabled:opacity-50 transition"
          >
            Connect Robinhood Account
          </button>
        </div>
      </div>
    );
  }

  if (isLinked && (!targetAccount || showAccountPicker)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-900 text-white p-6">
        <h2 className="text-3xl font-bold mb-6">Select Margin Account</h2>
        <div className="space-y-4 w-full max-w-md">
          {accounts.length > 1 && (
            <div
              onClick={() => selectAccount(ALL_ACCOUNTS_ID)}
              className="bg-gray-800 p-4 rounded-lg cursor-pointer hover:bg-gray-700 transition border border-gray-700 hover:border-green-500"
            >
              <h3 className="text-xl font-medium">All Accounts</h3>
              <p className="text-gray-400">Combined Robinhood view</p>
              <p className="text-green-400 mt-2 text-sm font-semibold">
                Available: ${accounts.reduce((sum, acc) => sum + (acc.balances.available || 0), 0)}
              </p>
            </div>
          )}
          {accounts.map((acc) => (
            <div 
              key={acc.account_id} 
              onClick={() => selectAccount(acc.account_id)}
              className="bg-gray-800 p-4 rounded-lg cursor-pointer hover:bg-gray-700 transition border border-gray-700 hover:border-green-500"
            >
              <h3 className="text-xl font-medium">{acc.name}</h3>
              <p className="text-gray-400">{acc.subtype} - ****{acc.mask}</p>
              <p className="text-green-400 mt-2 text-sm font-semibold">Available: ${acc.balances.available || 0}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!portfolioData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-900 text-white">
        <RefreshCw className="w-10 h-10 animate-spin text-green-500" />
      </div>
    );
  }

  const { kpi } = portfolioData;

  const COLORS = ['#10B981', '#3B82F6', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F43F5E', '#A78BFA', '#FBBF24', '#34D399', '#60A5FA', '#F87171', '#818CF8', '#A3E635'];
  
  const equityWeightData = [...portfolioData.holdings]
    .filter((h: any) => h.type === 'equity')
    .sort((a: any, b: any) => b.portfolio_weight - a.portfolio_weight)
    .map((h: any) => ({ name: h.ticker, value: h.portfolio_weight }));

  const optionWeightData = [...portfolioData.holdings]
    .filter((h: any) => h.type === 'derivative' || h.type === 'option')
    .sort((a: any, b: any) => b.portfolio_weight - a.portfolio_weight)
    .map((h: any) => ({ name: formatOSI(h.ticker), value: h.portfolio_weight }));

  const equities = sortedHoldings.filter((h: any) => h.type === 'equity' && h.ticker.toLowerCase().includes(searchQuery.toLowerCase()));
  const options = sortedHoldings.filter((h: any) => (h.type === 'derivative' || h.type === 'option') && (formatOSI(h.ticker).toLowerCase().includes(searchQuery.toLowerCase()) || h.ticker.toLowerCase().includes(searchQuery.toLowerCase())));

  const renderCustomizedLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, name }: any) => {
    if (percent < 0.04) return null; // Hide labels for small slices to prevent overlap
    const RADIAN = Math.PI / 180;
    const radius = outerRadius * 1.2;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);

    return (
      <text x={x} y={y} fill="#D1D5DB" textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central" fontSize={12} className="font-medium">
        {name}
      </text>
    );
  };

  const SortIcon = ({ columnKey }: { columnKey: string }) => {
    if (sortConfig.key !== columnKey) return null;
    return sortConfig.direction === 'asc' ? <ChevronUp size={16} className="inline ml-1" /> : <ChevronDown size={16} className="inline ml-1" />;
  };

  const renderTable = (data: any[], title: string, isOption: boolean) => (
    <div className="bg-gray-900 rounded-xl overflow-hidden border border-gray-800 shadow-lg mb-8">
      <div className="p-5 border-b border-gray-800 flex justify-between items-center bg-gray-800/30">
         <h3 className="text-lg font-semibold text-gray-200">{title} ({data.length})</h3>
         <div className="relative">
           <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
           <input 
             type="text" 
             placeholder="Search ticker..." 
             value={searchQuery}
             onChange={(e) => setSearchQuery(e.target.value)}
             className="pl-9 pr-4 py-1.5 bg-gray-950 border border-gray-700 rounded-md text-sm text-gray-200 focus:outline-none focus:border-green-500 w-48"
           />
         </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-800/80 text-gray-300 text-sm">
            <tr>
              <th className="p-4 font-medium cursor-pointer hover:text-white transition" onClick={() => handleSort('ticker')}>Ticker <SortIcon columnKey="ticker" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('quantity')}>Quantity <SortIcon columnKey="quantity" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('average_cost')}>Avg Cost <SortIcon columnKey="average_cost" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('current_price')}>Current Price <SortIcon columnKey="current_price" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('today_return_value')}>Today's Ret ($) <SortIcon columnKey="today_return_value" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('today_return_percent')}>Today's Ret (%) <SortIcon columnKey="today_return_percent" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('gain_loss_value')}>Total Ret ($) <SortIcon columnKey="gain_loss_value" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('gain_loss_percent')}>Total Ret (%) <SortIcon columnKey="gain_loss_percent" /></th>
              <th className="p-4 font-medium text-right cursor-pointer hover:text-white transition" onClick={() => handleSort('portfolio_weight')}>Weight <SortIcon columnKey="portfolio_weight" /></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {data.map((h: any, i: number) => (
              <tr key={i} className="hover:bg-gray-800/60 transition">
                <td className="p-4 font-medium text-white">{isOption ? formatOSI(h.ticker) : h.ticker}</td>
                <td className="p-4 text-right text-gray-300">{h.quantity}</td>
                <td className="p-4 text-right text-gray-300">${h.average_cost.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
                <td className="p-4 text-right text-gray-300">${h.current_price.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
                <td className={`p-4 text-right font-medium ${h.today_return_value >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {h.today_return_value >= 0 ? '+' : ''}{h.today_return_value ? h.today_return_value.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2}) : '0.00'}
                </td>
                <td className={`p-4 text-right font-medium ${h.today_return_percent >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {h.today_return_percent >= 0 ? '+' : ''}{h.today_return_percent ? h.today_return_percent.toFixed(2) : '0.00'}%
                </td>
                <td className={`p-4 text-right font-medium ${h.gain_loss_value >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {h.gain_loss_value >= 0 ? '+' : ''}{h.gain_loss_value.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}
                </td>
                <td className={`p-4 text-right font-medium ${h.gain_loss_percent >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {h.gain_loss_percent >= 0 ? '+' : ''}{h.gain_loss_percent.toFixed(2)}%
                </td>
                <td className="p-4 text-right text-gray-400">{h.portfolio_weight.toFixed(2)}%</td>
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td colSpan={9} className="p-8 text-center text-gray-500">No {title.toLowerCase()} found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header & Tabs */}
        <div className="bg-gray-900 rounded-xl border border-gray-800 shadow-md overflow-hidden">
          <div className="p-4 flex justify-between items-center">
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2">
                <Activity className="text-green-500" />
                Robinhood Command Center
              </h1>
              {selectedAccount && (
                <p className="mt-1 text-sm text-gray-400">
                  Viewing {selectedAccount.name} ({selectedAccount.subtype} - ****{selectedAccount.mask})
                </p>
              )}
            </div>
            <div className="flex items-center gap-4">
              <div className="flex bg-gray-950 rounded-lg p-1 border border-gray-800">
                <button 
                  onClick={() => setActiveTab('dashboard')}
                  className={`px-4 py-2 rounded-md font-medium text-sm transition ${activeTab === 'dashboard' ? 'bg-gray-800 text-white shadow' : 'text-gray-400 hover:text-gray-200'}`}
                >
                  Dashboard
                </button>
                <button 
                  onClick={() => setActiveTab('equities')}
                  className={`px-4 py-2 rounded-md font-medium text-sm transition ${activeTab === 'equities' ? 'bg-gray-800 text-white shadow' : 'text-gray-400 hover:text-gray-200'}`}
                >
                  Equities ({equities.length})
                </button>
                <button 
                  onClick={() => setActiveTab('options')}
                  className={`px-4 py-2 rounded-md font-medium text-sm transition ${activeTab === 'options' ? 'bg-gray-800 text-white shadow' : 'text-gray-400 hover:text-gray-200'}`}
                >
                  Options ({options.length})
                </button>
              </div>
              <button
                onClick={() => setShowAccountPicker(true)}
                className="px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg transition shadow-md border border-gray-700 text-sm font-medium"
              >
                Switch Account
              </button>
              <button onClick={() => fetchPortfolio(true)} className="p-2 bg-gray-800 hover:bg-gray-700 rounded-full transition shadow-md border border-gray-700">
                <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin text-green-500' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        {/* KPI Ribbon */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <KpiCard title="Total Positions" value={kpi.total_positions} icon={<Briefcase size={18}/>} />
          <KpiCard title="Asset Split" value={kpi.asset_split} icon={<PieIcon size={18}/>} />
          <KpiCard title="Portfolio Value" value={`$${kpi.total_account_value.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`} icon={<DollarSign size={18}/>} />
          <KpiCard title="Cash Available" value={`$${kpi.total_cash_available.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`} icon={<DollarSign size={18}/>} />
          <KpiCard title="Margin Used" value={`$${kpi.margin_used.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`} icon={<DollarSign size={18}/>} />
          <KpiCard title="Total Invested" value={`${(kpi.total_invested || kpi.leverage_ratio || 0).toFixed(1)}%`} icon={<Activity size={18}/>} />
        </div>

        {activeTab === 'dashboard' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 shadow-lg">
              <h3 className="text-lg font-semibold mb-4 text-gray-300">Equity Holdings Weight</h3>
              <div className="h-[350px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={equityWeightData} innerRadius={70} outerRadius={100} paddingAngle={2} dataKey="value" stroke="none" labelLine={false} label={renderCustomizedLabel}>
                      {equityWeightData.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      formatter={(value: any) => `${Number(value).toFixed(2)}%`} 
                      contentStyle={{backgroundColor: '#1F2937', border: '1px solid #374151', borderRadius: '8px'}} 
                      itemStyle={{color: '#F3F4F6'}} 
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
            
            <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 shadow-lg">
              <h3 className="text-lg font-semibold mb-4 text-gray-300">Option Holdings Weight</h3>
              <div className="h-[350px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={optionWeightData} innerRadius={70} outerRadius={100} paddingAngle={2} dataKey="value" stroke="none" labelLine={false} label={renderCustomizedLabel}>
                      {optionWeightData.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      formatter={(value: any) => `${Number(value).toFixed(2)}%`} 
                      contentStyle={{backgroundColor: '#1F2937', border: '1px solid #374151', borderRadius: '8px'}} 
                      itemStyle={{color: '#F3F4F6'}} 
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'equities' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            {renderTable(equities, "Equities", false)}
          </div>
        )}

        {activeTab === 'options' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            {renderTable(options, "Options", true)}
          </div>
        )}
        
      </div>
    </div>
  );
}

function KpiCard({ title, value, icon }: { title: string, value: string | number, icon: React.ReactNode }) {
  return (
    <div className="bg-gray-900 rounded-xl p-5 border border-gray-800 flex flex-col justify-between shadow-lg hover:border-gray-700 transition">
      <div className="flex items-center justify-between text-gray-400 mb-4">
        <span className="text-sm font-medium tracking-wide">{title}</span>
        <div className="bg-gray-800 p-2 rounded-lg text-green-500">
           {icon}
        </div>
      </div>
      <div className="text-2xl font-bold tracking-tight text-white">{value}</div>
    </div>
  );
}
