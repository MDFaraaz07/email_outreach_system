import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { motion } from 'framer-motion';
import { Search, RotateCcw, CheckCircle, XCircle, Clock, Loader2, Calendar } from 'lucide-react';
import { format } from 'date-fns';

const CampaignHistory = () => {
    const [campaigns, setCampaigns] = useState([]);
    const [loading, setLoading] = useState(true);

    const fetchCampaigns = async () => {
        setLoading(true);
        const { data, error } = await supabase
            .from('campaigns')
            .select('*')
            .order('created_at', { ascending: false });

        if (data) setCampaigns(data);
        setLoading(false);
    };

    useEffect(() => {
        fetchCampaigns();

        // Real-time subscription for live progress updates
        const subscription = supabase
            .channel('campaigns_updates')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'campaigns' }, (payload) => {
                // Update specific item in state without full refetch
                setCampaigns(prev => {
                    const exists = prev.find(c => c.id === payload.new.id);
                    if (exists) {
                        return prev.map(c => c.id === payload.new.id ? payload.new : c);
                    } else {
                        return [payload.new, ...prev];
                    }
                });
            })
            .subscribe();

        return () => {
            subscription.unsubscribe();
        };
    }, []);

    const getStatusColor = (status) => {
        switch (status) {
            case 'completed': return 'bg-green-100 text-green-700 border-green-200';
            case 'processing': return 'bg-blue-100 text-blue-700 border-blue-200';
            case 'scheduled': return 'bg-amber-100 text-amber-700 border-amber-200';
            case 'draft': return 'bg-slate-100 text-slate-600 border-slate-200';
            default: return 'bg-red-100 text-red-700 border-red-200';
        }
    };

    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6 max-w-6xl mx-auto pb-12">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900">Campaign History</h2>
                    <p className="text-muted-foreground">Monitor real-time progress and view past executions.</p>
                </div>
                <button onClick={fetchCampaigns} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                    <RotateCcw className="w-5 h-5 text-slate-500" />
                </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                            <tr>
                                <th className="px-6 py-4">Campaign Name</th>
                                <th className="px-6 py-4">Status</th>
                                <th className="px-6 py-4">Progress</th>
                                <th className="px-6 py-4">Stats</th>
                                <th className="px-6 py-4">Scheduled / Ran At</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {campaigns.length === 0 && !loading ? (
                                <tr>
                                    <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                                        No campaigns found.
                                    </td>
                                </tr>
                            ) : (
                                campaigns.map(campaign => {
                                    const progress = campaign.progress || { sent: 0, failed: 0, total: 0 };
                                    const percent = progress.total > 0
                                        ? Math.round(((progress.sent + progress.failed) / progress.total) * 100)
                                        : 0;

                                    return (
                                        <tr key={campaign.id} className="hover:bg-slate-50/50 transition-colors">
                                            <td className="px-6 py-4 font-medium text-slate-900">
                                                {campaign.name}
                                                <div className="text-xs text-muted-foreground font-normal mt-0.5">
                                                    ID: {campaign.id.slice(0, 8)}...
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${getStatusColor(campaign.status)} flex items-center gap-1.5 w-fit`}>
                                                    {campaign.status === 'processing' && <Loader2 className="w-3 h-3 animate-spin" />}
                                                    {campaign.status === 'completed' && <CheckCircle className="w-3 h-3" />}
                                                    {campaign.status === 'scheduled' && <Clock className="w-3 h-3" />}
                                                    <span className="uppercase tracking-wider">{campaign.status}</span>
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 w-64">
                                                {campaign.status === 'draft' || campaign.status === 'scheduled' ? (
                                                    <span className="text-slate-400 text-xs italic">Pending execution...</span>
                                                ) : (
                                                    <div className="space-y-1.5">
                                                        <div className="flex justify-between text-xs font-medium text-slate-600">
                                                            <span>{percent}%</span>
                                                            <span>{progress.sent + progress.failed}/{progress.total}</span>
                                                        </div>
                                                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                                            <div
                                                                className={`h-full transition-all duration-500 rounded-full ${campaign.status === 'processing' ? 'bg-blue-500' : 'bg-green-500'}`}
                                                                style={{ width: `${percent}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-3 text-xs">
                                                    <div className="flex items-center gap-1 text-green-700 bg-green-50 px-2 py-1 rounded border border-green-100">
                                                        <CheckCircle className="w-3 h-3" /> {progress.sent}
                                                    </div>
                                                    <div className="flex items-center gap-1 text-red-700 bg-red-50 px-2 py-1 rounded border border-red-100">
                                                        <XCircle className="w-3 h-3" /> {progress.failed}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-slate-500">
                                                <div className="flex items-center gap-2">
                                                    <Calendar className="w-4 h-4" />
                                                    {campaign.scheduled_at
                                                        ? format(new Date(campaign.scheduled_at), 'MMM d, h:mm a')
                                                        : format(new Date(campaign.created_at), 'MMM d, h:mm a')
                                                    }
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </motion.div>
    );
};

export default CampaignHistory;
