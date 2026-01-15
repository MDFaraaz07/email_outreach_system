import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, RotateCcw, CheckCircle, XCircle, Clock, Loader2, Calendar, Eye, X, Mail, User, ArrowLeft } from 'lucide-react';
import { formatDate } from '../lib/utils';

const CampaignHistory = () => {
    const [campaigns, setCampaigns] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedCampaign, setSelectedCampaign] = useState(null);
    const [leadDetails, setLeadDetails] = useState([]);
    const [detailsLoading, setDetailsLoading] = useState(false);

    const fetchCampaigns = async () => {
        setLoading(true);
        try {
            // Fetch traditional campaigns
            const { data: traditional } = await supabase
                .from('campaigns')
                .select('*')
                .order('created_at', { ascending: false });

            // Fetch AI campaigns
            const { data: aiCampaigns } = await supabase
                .from('ai_campaigns')
                .select('*')
                .order('created_at', { ascending: false });

            const merged = [
                ...(traditional || []).map(c => ({ ...c, type: 'traditional' })),
                ...(aiCampaigns || []).map(c => ({ ...c, type: 'ai' }))
            ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

            setCampaigns(merged);
        } catch (err) {
            console.error('Error fetching campaigns:', err);
        } finally {
            setLoading(false);
        }
    };

    const fetchLeadDetails = async (campaign) => {
        setSelectedCampaign(campaign);
        setDetailsLoading(true);
        try {
            const { data, error } = await supabase
                .from('ai_campaign_leads')
                .select('*')
                .eq('campaign_id', campaign.id)
                .eq('sent', true)
                .order('sent_at', { ascending: false });

            if (data) setLeadDetails(data);
        } catch (err) {
            console.error('Error fetching lead details:', err);
        } finally {
            setDetailsLoading(false);
        }
    };

    useEffect(() => {
        fetchCampaigns();

        const sub1 = supabase
            .channel('campaigns_updates')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'campaigns' }, () => fetchCampaigns())
            .subscribe();

        const sub2 = supabase
            .channel('ai_campaign_updates')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_campaigns' }, () => fetchCampaigns())
            .subscribe();

        return () => {
            sub1.unsubscribe();
            sub2.unsubscribe();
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

    if (selectedCampaign) {
        return (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-6 max-w-6xl mx-auto pb-12">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => setSelectedCampaign(null)}
                            className="p-2 hover:bg-slate-100 rounded-full transition-colors"
                        >
                            <ArrowLeft className="w-6 h-6 text-slate-500" />
                        </button>
                        <div>
                            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                                {selectedCampaign.name}
                            </h2>
                            <p className="text-muted-foreground flex items-center gap-2">
                                Outreached Leads Log
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                                {leadDetails.length} emails sent
                            </p>
                        </div>
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                                <tr>
                                    <th className="px-6 py-4">Recipient</th>
                                    <th className="px-6 py-4">Generated Email</th>
                                    <th className="px-6 py-4">Sent At</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {detailsLoading ? (
                                    <tr>
                                        <td colSpan={3} className="px-6 py-12 text-center">
                                            <Loader2 className="w-8 h-8 animate-spin mx-auto text-indigo-500" />
                                        </td>
                                    </tr>
                                ) : leadDetails.length === 0 ? (
                                    <tr>
                                        <td colSpan={3} className="px-6 py-12 text-center text-muted-foreground">
                                            No outreached leads found for this campaign yet.
                                        </td>
                                    </tr>
                                ) : (
                                    leadDetails.map(lead => (
                                        <tr key={lead.id} className="hover:bg-slate-50/50 transition-colors">
                                            <td className="px-6 py-4 align-top w-1/4">
                                                <div className="font-semibold text-slate-900">
                                                    {lead.lead_data.Name || lead.lead_data.name || 'Unknown Name'}
                                                </div>
                                                <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                                                    <Mail className="w-3 h-3" />
                                                    {lead.lead_data.Email || lead.lead_data.email}
                                                </div>
                                                {lead.lead_data.CompanyName && (
                                                    <div className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded mt-2 w-fit">
                                                        {lead.lead_data.CompanyName}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4 align-top max-w-lg">
                                                <div className="bg-slate-50 border rounded-lg p-3 text-xs space-y-2">
                                                    <div className="font-bold text-slate-700">Sub: {lead.ai_subject}</div>
                                                    <div className="text-slate-600 leading-relaxed whitespace-pre-wrap line-clamp-4 hover:line-clamp-none cursor-help transition-all">
                                                        {lead.ai_body}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 align-top w-48 text-slate-500">
                                                <div className="flex items-center gap-2">
                                                    <Clock className="w-3.5 h-3.5" />
                                                    {formatDate(lead.sent_at)}
                                                </div>
                                                <div className="text-[10px] text-green-600 font-bold uppercase mt-1">Successfully Outreached</div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </motion.div>
        );
    }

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
                                <th className="px-6 py-4">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {campaigns.length === 0 && !loading ? (
                                <tr>
                                    <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">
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
                                                <div className="flex items-center gap-2">
                                                    {campaign.name}
                                                    {campaign.type === 'ai' && (
                                                        <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">AI</span>
                                                    )}
                                                </div>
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
                                            <td className="px-6 py-4 w-48">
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
                                                    <div className="flex items-center gap-1 text-green-700 bg-green-50 px-2 py-1 rounded border border-green-100 font-bold">
                                                        <CheckCircle className="w-3 h-3" /> {progress.sent}
                                                    </div>
                                                    <div className="flex items-center gap-1 text-red-700 bg-red-50 px-2 py-1 rounded border border-red-100 font-bold">
                                                        <XCircle className="w-3 h-3" /> {progress.failed}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-slate-500">
                                                <div className="flex items-center gap-2">
                                                    <Calendar className="w-4 h-4" />
                                                    {campaign.scheduled_at
                                                        ? formatDate(campaign.scheduled_at)
                                                        : formatDate(campaign.created_at)
                                                    }
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                {campaign.type === 'ai' ? (
                                                    <button
                                                        onClick={() => fetchLeadDetails(campaign)}
                                                        className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-all border border-indigo-200"
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                        View Leads
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-slate-400 italic">No detailed log</span>
                                                )}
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
