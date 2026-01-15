import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Send, AlertCircle, Loader2, ChevronRight, ChevronLeft } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { formatDate } from '../lib/utils';

const OutreachManager = ({ leads, headers, template }) => {
    const [sending, setSending] = useState(false);
    const [progress, setProgress] = useState({ sent: 0, total: 0, failed: 0 });
    const [previewIndex, setPreviewIndex] = useState(0);
    const [logs, setLogs] = useState([]);

    const mergeContent = (text, lead) => {
        let merged = text || '';
        headers.forEach(header => {
            const regex = new RegExp(`{{${header}}}`, 'g');
            merged = merged.replace(regex, lead[header] || '');
        });
        return merged;
    };

    const currentLead = leads[previewIndex];
    const mergedSubject = currentLead ? mergeContent(template.subject, currentLead) : '';
    const mergedBody = currentLead ? mergeContent(template.body, currentLead) : '';

    const startOutreach = async () => {
        if (!template.subject || !template.body) {
            alert("Please configure a subject and body first.");
            return;
        }

        setSending(true);
        setLogs([]);
        setProgress({ sent: 0, total: leads.length, failed: 0 });

        // 1. Create Campaign Record for Manual Run
        const { data: userData } = await supabase.auth.getUser();
        if (!userData?.user) return; // Should allow processing but ideally we link to user

        const { data: campaign, error: createError } = await supabase.from('campaigns').insert({
            name: `Manual Run - ${formatDate(new Date())}`,
            list_id: leads[0]?.list_id, // Best effort guess or null if pure usage
            template_id: template.id,
            status: 'processing',
            user_id: userData.user.id,
            total_leads: leads.length,
            progress: { sent: 0, failed: 0, total: leads.length }
        }).select().single();

        const campaignId = campaign?.id;
        let currentSent = 0;
        let currentFailed = 0;

        const webhookUrl = "https://n8n-yhmihuaj.us-west-1.clawcloudrun.com/webhook/email-on";

        for (let i = 0; i < leads.length; i++) {
            const lead = leads[i];
            const payload = {
                ...lead,
                _email_subject: mergeContent(template.subject, lead),
                _email_body: mergeContent(template.body, lead),
                _campaign_id: campaignId
            };

            try {
                const response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (response.ok) {
                    currentSent++;
                    setProgress(prev => ({ ...prev, sent: prev.sent + 1 }));
                    setLogs(prev => [`Success: Row ${i + 1}`, ...prev]);
                } else {
                    throw new Error(response.statusText);
                }
            } catch (error) {
                console.error(error);
                currentFailed++;
                setProgress(prev => ({ ...prev, failed: prev.failed + 1 }));
                setLogs(prev => [`Failed: Row ${i + 1} - ${error.message}`, ...prev]);
            }

            // Sync Progress to DB every 5 items or on last item
            if (campaignId && ((i + 1) % 5 === 0 || i === leads.length - 1)) {
                await supabase.from('campaigns').update({
                    progress: { sent: currentSent, failed: currentFailed, total: leads.length }
                }).eq('id', campaignId);
            }

            await new Promise(r => setTimeout(r, 200));
        }

        // Finalize DB
        if (campaignId) {
            await supabase.from('campaigns').update({
                status: 'completed',
                progress: { sent: currentSent, failed: currentFailed, total: leads.length }
            }).eq('id', campaignId);
        }

        setSending(false);
    };

    if (!leads || leads.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground border border-dashed border-border rounded-lg bg-muted/10">
                <AlertCircle className="w-8 h-8 mb-2" />
                <p>No data found to preview.</p>
            </div>
        );
    }

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-6"
        >
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold tracking-tight">Campaign Manager</h2>
                    <p className="text-muted-foreground mt-1 text-sm">Preview and execute your outreach.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Preview Section */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between mb-2">
                        <h3 className="font-semibold text-sm">Email Preview</h3>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setPreviewIndex(Math.max(0, previewIndex - 1))}
                                disabled={previewIndex === 0}
                                className="p-1 rounded-md hover:bg-muted disabled:opacity-50 transition-colors"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-xs font-mono text-muted-foreground">
                                {previewIndex + 1} / {leads.length}
                            </span>
                            <button
                                onClick={() => setPreviewIndex(Math.min(leads.length - 1, previewIndex + 1))}
                                disabled={previewIndex === leads.length - 1}
                                className="p-1 rounded-md hover:bg-muted disabled:opacity-50 transition-colors"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    <div className="bg-card rounded-lg border border-border shadow-sm overflow-hidden">
                        <div className="bg-muted/30 px-6 py-3 border-b border-border">
                            <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Subject</div>
                            <div className="font-medium text-sm">{mergedSubject || "(No Subject)"}</div>
                        </div>
                        <div className="p-6 h-[400px] overflow-y-auto whitespace-pre-wrap font-sans text-sm leading-relaxed">
                            {mergedBody || "(No Body)"}
                        </div>
                    </div>
                </div>

                {/* Action Section */}
                <div className="space-y-6">
                    <div className="bg-card rounded-lg p-6 border border-border shadow-sm">
                        <h3 className="font-semibold mb-4 text-sm">Execution Status</h3>

                        {!sending && progress.total === 0 ? (
                            <div className="text-center py-8">
                                <button
                                    onClick={startOutreach}
                                    disabled={!template.body}
                                    className="inline-flex items-center gap-2 px-6 py-2.5 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-all shadow-sm disabled:opacity-50"
                                >
                                    <Send className="w-4 h-4" />
                                    Start Campaign
                                </button>
                                <p className="mt-4 text-xs text-muted-foreground">
                                    Ready to process <span className="font-bold text-foreground">{leads.length}</span> records.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-muted-foreground">Completion</span>
                                    <span className="font-medium">
                                        {Math.round(((progress.sent + progress.failed) / progress.total) * 100)}%
                                    </span>
                                </div>

                                <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-primary transition-all duration-300"
                                        style={{ width: `${((progress.sent + progress.failed) / progress.total) * 100}%` }}
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="bg-muted/30 p-3 rounded border border-border">
                                        <div className="text-xl font-bold">{progress.sent}</div>
                                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Success</div>
                                    </div>
                                    <div className="bg-muted/30 p-3 rounded border border-border">
                                        <div className="text-xl font-bold">{progress.failed}</div>
                                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Failed</div>
                                    </div>
                                </div>

                                <div className="h-40 overflow-y-auto bg-muted/20 font-mono text-[10px] p-3 rounded border border-border space-y-1">
                                    {logs.map((log, i) => (
                                        <div key={i} className={log.includes('Failed') ? 'text-destructive' : 'text-green-600'}>
                                            {log}
                                        </div>
                                    ))}
                                    {sending && (
                                        <div className="flex items-center gap-2 text-muted-foreground animate-pulse">
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            Processing...
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </motion.div>
    );
};

export default OutreachManager;
