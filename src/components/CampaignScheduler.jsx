import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabaseClient';
import { Calendar, Clock, Save, Link as LinkIcon, AlertCircle, CheckCircle } from 'lucide-react';
import { motion } from 'framer-motion';

const CampaignScheduler = ({ leadLists, templates }) => {
    const [name, setName] = useState('');
    const [selectedListId, setSelectedListId] = useState('');
    const [selectedTemplateId, setSelectedTemplateId] = useState('');
    const [scheduledAt, setScheduledAt] = useState('');
    const [mapping, setMapping] = useState({});
    const [requiredVars, setRequiredVars] = useState([]);

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState(null);

    // Auto-detect variables when template updates
    useEffect(() => {
        if (!selectedTemplateId) {
            setRequiredVars([]);
            return;
        }
        const template = templates.find(t => t.id === selectedTemplateId);
        if (template) {
            const matches = template.body.match(/{{(.*?)}}/g) || [];
            const subjectMatches = template.subject?.match(/{{(.*?)}}/g) || [];

            const uniqueVars = [...new Set([...matches, ...subjectMatches])].map(v => v.replace(/{{|}}/g, ''));
            setRequiredVars(uniqueVars);

            // Auto-map if names match
            const detectedMapping = {};
            const listHeaders = leadLists.find(l => l.id === selectedListId)?.headers || [];

            uniqueVars.forEach(v => {
                if (listHeaders.includes(v)) detectedMapping[v] = v;
                // Simple fuzzy matching (optional, keeping strict for now)
            });
            setMapping(detectedMapping);
        }
    }, [selectedTemplateId, selectedListId, templates, leadLists]);

    const handleSave = async (status = 'draft') => {
        if (!name) return alert("Please enter a campaign name.");
        if (!selectedListId) return alert("Select a Lead List.");
        if (!selectedTemplateId) return alert("Select a Template.");
        if (status === 'scheduled' && !scheduledAt) return alert("Set a date and time to schedule.");

        setLoading(true);
        setMessage(null);

        const { data: user } = await supabase.auth.getUser();

        const payload = {
            name,
            list_id: selectedListId,
            template_id: selectedTemplateId,
            mapping,
            scheduled_at: scheduledAt || null,
            status,
            user_id: user.user.id
        };

        const { error } = await supabase.from('campaigns').insert(payload);

        setLoading(false);
        if (error) {
            alert("Error saving: " + error.message);
        } else {
            setMessage({ type: 'success', text: status === 'scheduled' ? "Campaign Scheduled!" : "Draft Saved." });
            // Reset form optionally? Keeping it for now.
        }
    };

    const selectedListHeaders = leadLists.find(l => l.id === selectedListId)?.headers || [];

    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="max-w-4xl mx-auto space-y-8 pb-12">

            {/* Header */}
            <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">Campaign Scheduler</h2>
                <p className="text-muted-foreground">Configure and schedule automated outreach campaigns.</p>
            </div>

            {/* 1. Configuration */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-700">Campaign Name</label>
                        <input
                            className="w-full px-3 py-2 border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                            placeholder="e.g. Q1 Outreach"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                            <Clock className="w-4 h-4" /> Schedule Execution
                        </label>
                        <input
                            type="datetime-local"
                            className="w-full px-3 py-2 border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                            value={scheduledAt}
                            onChange={(e) => setScheduledAt(e.target.value)}
                        />
                        <p className="text-xs text-amber-600 bg-amber-50 px-2 py-1 rounded border border-amber-100 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" />
                            Note: The Dashboard must be OPEN at this time for proper execution.
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
                    <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-700">Lead List</label>
                        <select
                            className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                            value={selectedListId}
                            onChange={(e) => setSelectedListId(e.target.value)}
                        >
                            <option value="">-- Select List --</option>
                            {leadLists.map(l => (
                                <option key={l.id} value={l.id}>{l.name} ({l.data?.length || 0} leads)</option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-700">Email Template</label>
                        <select
                            className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                            value={selectedTemplateId}
                            onChange={(e) => setSelectedTemplateId(e.target.value)}
                        >
                            <option value="">-- Select Template --</option>
                            {templates.map(t => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* 2. Variable Mapping */}
            {selectedTemplateId && (
                <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                        <LinkIcon className="w-4 h-4 text-blue-600" />
                        <h3 className="font-semibold text-slate-800">Map Variables</h3>
                    </div>

                    {requiredVars.length === 0 ? (
                        <p className="text-sm text-muted-foreground italic">No variables detected in the selected template.</p>
                    ) : (
                        <div className="space-y-3">
                            {requiredVars.map(variable => (
                                <div key={variable} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded text-slate-600">
                                            {`{{${variable}}}`}
                                        </span>
                                        <span className="text-sm text-slate-400">maps to</span>
                                    </div>
                                    <div className="w-1/2">
                                        <select
                                            className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded bg-white outline-none focus:border-blue-500"
                                            value={mapping[variable] || ''}
                                            onChange={(e) => setMapping({ ...mapping, [variable]: e.target.value })}
                                        >
                                            <option value="">Select Column...</option>
                                            {selectedListHeaders.map(h => (
                                                <option key={h} value={h}>{h}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-4">
                {message && (
                    <div className="flex items-center gap-2 text-green-600 bg-green-50 px-3 py-2 rounded-lg border border-green-100 text-sm animate-in fade-in slide-in-from-bottom-2">
                        <CheckCircle className="w-4 h-4" />
                        {message.text}
                    </div>
                )}
                <button
                    onClick={() => handleSave('draft')}
                    disabled={loading}
                    className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
                >
                    Save Draft
                </button>
                <button
                    onClick={() => handleSave('scheduled')}
                    disabled={loading}
                    className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-sm flex items-center gap-2 disabled:opacity-50 transition-all"
                >
                    {loading ? <span className="animate-spin">⏳</span> : <Calendar className="w-4 h-4" />}
                    Schedule Campaign
                </button>
            </div>
        </motion.div>
    );
};

export default CampaignScheduler;
