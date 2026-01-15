import React, { useState, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import { Upload, Play, Pause, ChevronLeft, ChevronRight, Send, Check, RefreshCw, List, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { supabase } from '../lib/supabaseClient';
import { cn, formatDate, formatTime } from '../lib/utils';

const AIPersonalizer = ({ onComplete }) => {
    const [step, setStep] = useState('loading');
    const [campaigns, setCampaigns] = useState([]);
    const [campaignId, setCampaignId] = useState(null);
    const [campaignName, setCampaignName] = useState('');
    const [leads, setLeads] = useState([]);
    const [concurrency, setConcurrency] = useState(10);
    const [previewIndex, setPreviewIndex] = useState(0);
    const [isGenerating, setIsGenerating] = useState(false);
    const [isSendingEnabled, setIsSendingEnabled] = useState(true);
    const [sendCountdown, setSendCountdown] = useState(0);
    const [isAutoApproveEnabled, setIsAutoApproveEnabled] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editSubject, setEditSubject] = useState('');
    const [editBody, setEditBody] = useState('');

    const fileInputRef = useRef(null);
    const fetchIntervalRef = useRef(null);
    const genIntervalRef = useRef(null);
    const sendIntervalRef = useRef(null);
    const processingGenRef = useRef(false);
    const processingSendRef = useRef(false);

    // Load campaigns on mount and check for auto-resume
    useEffect(() => {
        const init = async () => {
            const { data: campaignList } = await supabase
                .from('ai_campaigns')
                .select('*')
                .order('created_at', { ascending: false });

            if (campaignList && campaignList.length > 0) {
                setCampaigns(campaignList);

                // Try to auto-resume from localStorage
                const savedId = localStorage.getItem('active_ai_campaign_id');
                const activeCampaign = campaignList.find(c => c.id === savedId);

                if (activeCampaign) {
                    await selectCampaign(activeCampaign);
                    // If the campaign was processing, auto-start generation
                    if (activeCampaign.status === 'processing') {
                        setIsGenerating(true);
                    }
                } else {
                    setStep('select_campaign');
                }
            } else {
                setStep('upload');
            }
        };
        init();
    }, []);

    const selectCampaign = async (campaign) => {
        setCampaignId(campaign.id);
        setCampaignName(campaign.name);
        setStep('processing');
        localStorage.setItem('active_ai_campaign_id', campaign.id);

        // Initial progress calculation for history tab persistence
        const { data: stats } = await supabase.from('ai_campaign_leads').select('sent, status').eq('campaign_id', campaign.id);
        if (stats) {
            const sent = stats.filter(l => l.sent).length;
            const failed = stats.filter(l => l.status?.includes('failed')).length;
            const total = stats.length;
            await supabase.from('ai_campaigns').update({
                progress: { sent, failed, total },
                status: sent + failed === total ? 'completed' : 'processing'
            }).eq('id', campaign.id);
        }
    };

    const startNewCampaign = () => {
        localStorage.removeItem('active_ai_campaign_id');
        setCampaignId(null);
        setStep('upload');
    };

    // Fetch leads periodically when campaign is active
    useEffect(() => {
        if (campaignId && step === 'processing') {
            fetchLeads();
            fetchIntervalRef.current = setInterval(fetchLeads, 3000);
        }

        return () => {
            if (fetchIntervalRef.current) {
                clearInterval(fetchIntervalRef.current);
            }
        };
    }, [campaignId, step]);

    const fetchLeads = async () => {
        if (!campaignId) return;

        const { data } = await supabase
            .from('ai_campaign_leads')
            .select('*')
            .eq('campaign_id', campaignId)
            .order('created_at', { ascending: true });

        if (data) {
            console.log('Fetched leads:', data.length, 'Ready for review:', data.filter(l => l.status === 'ready_for_review' && !l.approved).length);
            setLeads(data);
        }
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const name = prompt("Campaign Name:", file.name.replace('.csv', '')) || "Untitled";

        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: async (results) => {
                if (!results.data || results.data.length === 0) {
                    alert("No data in CSV");
                    return;
                }

                const { data: userData } = await supabase.auth.getUser();

                const { data: campaign } = await supabase
                    .from('ai_campaigns')
                    .insert({
                        name: name,
                        total_leads: results.data.length,
                        user_id: userData.user.id,
                        status: 'processing',
                        progress: { sent: 0, failed: 0, total: results.data.length }
                    })
                    .select()
                    .single();

                if (!campaign) return;

                const leadsToInsert = results.data.map(row => ({
                    campaign_id: campaign.id,
                    lead_data: row,
                    status: 'pending_generation'
                }));

                await supabase.from('ai_campaign_leads').insert(leadsToInsert);

                setCampaignId(campaign.id);
                setCampaignName(campaign.name);
                setStep('processing');
            }
        });
    };

    // Generation Worker
    const startGeneration = () => {
        if (isGenerating) return;
        setIsGenerating(true);

        genIntervalRef.current = setInterval(async () => {
            if (processingGenRef.current) {
                console.log('Still processing previous batch, skipping...');
                return;
            }

            processingGenRef.current = true;

            // FETCH FRESH DATA instead of using stale closure
            const { data: freshLeads } = await supabase
                .from('ai_campaign_leads')
                .select('*')
                .eq('campaign_id', campaignId)
                .order('created_at', { ascending: true });

            if (!freshLeads) {
                processingGenRef.current = false;
                return;
            }

            const pending = freshLeads.filter(l => l.status === 'pending_generation');
            console.log('Pending leads to process:', pending.length);
            console.log('Pending lead IDs:', pending.map(l => l.id));

            if (pending.length === 0) {
                console.log('No more pending leads, stopping generation');
                processingGenRef.current = false;
                stopGeneration();
                return;
            }

            const batch = pending.slice(0, concurrency);
            console.log('Processing batch of', batch.length, 'leads');

            if (batch.length > 0) {
                await Promise.all(batch.map(lead => processLead(lead.id)));
            }

            processingGenRef.current = false;
        }, 2000); // Increased to 2 seconds to give webhooks time
    };

    const stopGeneration = () => {
        setIsGenerating(false);
        if (genIntervalRef.current) {
            clearInterval(genIntervalRef.current);
            genIntervalRef.current = null;
        }
        processingGenRef.current = false;
    };

    const processLead = async (leadId) => {
        try {
            console.log('Processing lead:', leadId);
            await supabase.from('ai_campaign_leads').update({ status: 'generating' }).eq('id', leadId);

            const { data: lead } = await supabase.from('ai_campaign_leads').select('*').eq('id', leadId).single();
            if (!lead) {
                console.error('Lead not found:', leadId);
                return;
            }

            console.log('Calling webhook for lead:', leadId);

            // Add timeout to prevent hanging
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

            const response = await fetch("https://n8n-yhmihuaj.us-west-1.clawcloudrun.com/webhook/email-personalize", {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(lead.lead_data),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            console.log('Webhook response status:', response.status);

            if (response.ok) {
                const rawData = await response.json();
                console.log('Webhook raw data received:', rawData);

                // Strictly handle the array format specified by the user: [{ email, subject, name, sendto, companyname }]
                const resultObj = Array.isArray(rawData) ? rawData[0] : rawData;

                if (!resultObj) {
                    throw new Error("Webhook returned an empty or invalid response.");
                }

                // Map fields exactly as provided by user
                const generatedBody = resultObj.email || "";
                const generatedSubject = resultObj.subject || "";

                // Update lead_data with the values from the webhook (sendto, companyname, name)
                const updatedLeadData = {
                    ...lead.lead_data,
                    // Use the keys provided by the webhook but map to our standard headers if they changed
                    ...(resultObj.sendto && { Email: resultObj.sendto, email: resultObj.sendto }),
                    ...(resultObj.name && { Name: resultObj.name, name: resultObj.name }),
                    ...(resultObj.companyname && { CompanyName: resultObj.companyname, companyname: resultObj.companyname }),
                    ...(resultObj.website && { Website: resultObj.website, website: resultObj.website })
                };

                const { data: updateData, error: updateError } = await supabase.from('ai_campaign_leads').update({
                    ai_body: generatedBody,
                    ai_subject: generatedSubject,
                    lead_data: updatedLeadData,
                    status: 'ready_for_review',
                    approved: isAutoApproveEnabled,
                    approved_at: isAutoApproveEnabled ? new Date().toISOString() : null,
                    generated_at: new Date().toISOString()
                }).eq('id', leadId).select();

                if (updateError) {
                    console.error('Failed to update lead metadata:', updateError);
                    throw new Error("Database update failed: " + updateError.message);
                }

                console.log('Successfully moved lead to ready_for_review:', leadId);
            } else {
                throw new Error("Webhook failed with status: " + response.status);
            }
        } catch (err) {
            console.error('Error processing lead:', leadId, err);
            await supabase.from('ai_campaign_leads').update({
                status: 'failed_generation',
                send_error: err.message
            }).eq('id', leadId);
        }
    };

    const approveLead = async (leadId, manualBody, manualSubject) => {
        const updatePayload = {
            approved: true,
            approved_at: new Date().toISOString()
        };

        if (manualBody !== undefined) updatePayload.ai_body = manualBody;
        if (manualSubject !== undefined) updatePayload.ai_subject = manualSubject;

        await supabase.from('ai_campaign_leads').update(updatePayload).eq('id', leadId);
        setIsEditing(false);
        await fetchLeads();
    };

    const rejectLead = async (leadId) => {
        if (!leadId) return;

        try {
            console.log('Rejecting lead:', leadId);
            const { error } = await supabase.from('ai_campaign_leads').update({
                status: 'rejected'
            }).eq('id', leadId);

            if (error) throw error;

            setIsEditing(false);
            setEditSubject('');
            setEditBody('');
            await fetchLeads();
        } catch (err) {
            console.error('Error rejecting lead:', err);
            alert('Error rejecting lead: ' + err.message);
        }
    };

    const approveAll = async () => {
        const ready = leads.filter(l => l.status === 'ready_for_review' && !l.approved);
        for (const lead of ready) {
            await supabase.from('ai_campaign_leads').update({
                approved: true,
                approved_at: new Date().toISOString()
            }).eq('id', lead.id);
        }
        await fetchLeads();
    };

    // Auto Sending Worker - starts automatically when there are approved emails
    useEffect(() => {
        if (!campaignId || step !== 'processing' || !isSendingEnabled) {
            setSendCountdown(0);
            return;
        }

        const checkAndSend = async () => {
            if (processingSendRef.current || !isSendingEnabled) return;

            const { data: freshLeads } = await supabase
                .from('ai_campaign_leads')
                .select('*')
                .eq('campaign_id', campaignId);

            if (!freshLeads) return;

            const toSend = freshLeads.filter(l => l.approved && !l.sent && l.status !== 'sending');

            if (toSend.length > 0 && !processingSendRef.current && isSendingEnabled) {
                processingSendRef.current = true;

                const nextLead = toSend[0];
                const randomDelay = Math.floor(Math.random() * (15 - 5 + 1) + 5); // 5-15 seconds

                console.log(`Next email will send in ${randomDelay} seconds...`);

                // Countdown
                for (let i = randomDelay; i > 0; i--) {
                    if (!isSendingEnabled) break;
                    setSendCountdown(i);
                    await new Promise(r => setTimeout(r, 1000));
                }

                if (isSendingEnabled) {
                    setSendCountdown(0);
                    await sendLead(nextLead.id);
                } else {
                    setSendCountdown(0);
                }
                processingSendRef.current = false;
            }
        };

        const interval = setInterval(checkAndSend, 1000);
        return () => clearInterval(interval);
    }, [campaignId, step, isSendingEnabled]);

    const sendLead = async (leadId) => {
        try {
            await supabase.from('ai_campaign_leads').update({ status: 'sending' }).eq('id', leadId);

            const { data: lead } = await supabase.from('ai_campaign_leads').select('*').eq('id', leadId).single();
            if (!lead) return;

            console.log('Sending email to:', lead.lead_data.Email || lead.lead_data.Name);

            // Add timeout for sending as well
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

            const response = await fetch("https://n8n-yhmihuaj.us-west-1.clawcloudrun.com/webhook/email-on", {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sendto: lead.lead_data.Email || lead.lead_data.email || "",
                    subject: lead.ai_subject,
                    email: lead.ai_body
                }),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (response.ok) {
                await supabase.from('ai_campaign_leads').update({
                    sent: true,
                    sent_at: new Date().toISOString(),
                    status: 'sent'
                }).eq('id', leadId);
                console.log('✅ Email sent successfully');

                // Update campaign progress aggregate
                const { data: freshStats } = await supabase.from('ai_campaign_leads').select('sent, status').eq('campaign_id', campaignId);
                if (freshStats) {
                    const sent = freshStats.filter(l => l.sent).length;
                    const failed = freshStats.filter(l => l.status?.includes('failed')).length;
                    const total = freshStats.length;

                    await supabase.from('ai_campaigns').update({
                        progress: { sent, failed, total },
                        status: sent + failed === total ? 'completed' : 'processing'
                    }).eq('id', campaignId);
                }
            } else {
                throw new Error(response.statusText);
            }
        } catch (err) {
            console.error('❌ Send failed:', err);
            await supabase.from('ai_campaign_leads').update({
                send_error: err.message,
                status: 'failed_send'
            }).eq('id', leadId);
        }
    };

    useEffect(() => {
        return () => {
            stopGeneration();
        };
    }, []);

    const stats = {
        total: leads.length,
        pending: leads.filter(l => l.status === 'pending_generation').length,
        generating: leads.filter(l => l.status === 'generating').length,
        ready: leads.filter(l => l.status === 'ready_for_review' && !l.approved).length,
        approved: leads.filter(l => l.approved && !l.sent).length,
        sending: leads.filter(l => l.status === 'sending').length,
        sent: leads.filter(l => l.sent).length,
        failed: leads.filter(l => l.status?.includes('failed')).length
    };

    const readyForReview = leads.filter(l => l.status === 'ready_for_review' && !l.approved);

    // Keep preview index in valid range
    useEffect(() => {
        if (readyForReview.length > 0 && previewIndex >= readyForReview.length) {
            setPreviewIndex(readyForReview.length - 1);
        }
        if (readyForReview.length === 0) {
            setPreviewIndex(0);
        }
    }, [readyForReview.length]);

    const currentReview = readyForReview[previewIndex];

    if (step === 'loading') {
        return <div className="flex items-center justify-center p-12"><RefreshCw className="w-8 h-8 animate-spin text-indigo-600" /></div>;
    }

    if (step === 'select_campaign') {
        return (
            <div className="max-w-4xl mx-auto mt-8 space-y-6">
                <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-bold">AI Campaigns</h2>
                    <button onClick={startNewCampaign} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium">
                        + New Campaign
                    </button>
                </div>
                <div className="grid gap-4">
                    {campaigns.map(campaign => (
                        <div key={campaign.id} onClick={() => selectCampaign(campaign)} className="p-6 bg-white border border-slate-200 rounded-xl hover:border-indigo-300 cursor-pointer transition shadow-sm hover:shadow-md">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="font-bold text-lg">{campaign.name}</h3>
                                    <p className="text-sm text-slate-500">{campaign.total_leads} leads</p>
                                </div>
                                <div className="text-xs text-slate-400">
                                    {formatDate(campaign.created_at)}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (step === 'upload') {
        return (
            <div className="max-w-2xl mx-auto mt-12">
                <div
                    className="border-2 border-dashed border-indigo-300 rounded-xl p-16 flex flex-col items-center justify-center bg-indigo-50/50 hover:bg-indigo-100/50 transition cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                >
                    <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csv" className="hidden" />
                    <div className="p-4 bg-indigo-500 text-white rounded-full mb-4">
                        <Upload className="w-10 h-10" />
                    </div>
                    <h3 className="text-2xl font-bold text-slate-900 mb-2">Upload CSV to Start</h3>
                    <p className="text-slate-600 text-center max-w-md">
                        Upload leads and start simultaneous generation, review, and sending.
                    </p>
                </div>
                {campaigns.length > 0 && (
                    <div className="mt-6 text-center">
                        <button onClick={() => setStep('select_campaign')} className="text-sm text-indigo-600 hover:text-indigo-700 flex items-center gap-2 mx-auto">
                            <List className="w-4 h-4" /> Or select existing campaign
                        </button>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-12">
            {/* Header */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                    <div>
                        <h2 className="text-2xl font-bold">{campaignName}</h2>
                        <p className="text-sm text-slate-500">{stats.total} leads</p>
                    </div>
                    <button onClick={() => setStep('select_campaign')} className="text-sm text-indigo-600 hover:text-indigo-700">
                        ← Back
                    </button>
                </div>

                <div className="flex items-center gap-4 flex-wrap">
                    <div className="flex items-center gap-2">
                        <label className="text-sm font-medium">Batch:</label>
                        <input
                            type="number"
                            value={concurrency}
                            onChange={(e) => setConcurrency(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))}
                            className="w-20 px-3 py-1.5 border rounded text-sm"
                        />
                    </div>
                    <button
                        onClick={isGenerating ? stopGeneration : startGeneration}
                        className={`px-4 py-2 rounded font-medium ${isGenerating ? 'bg-red-500 hover:bg-red-600' : 'bg-indigo-600 hover:bg-indigo-700'} text-white`}
                    >
                        {isGenerating ? "⏸ Stop Gen" : "▶ Start Gen"}
                    </button>
                    <button
                        onClick={approveAll}
                        className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded font-medium"
                        disabled={stats.ready === 0}
                    >
                        ✓ Approve All ({stats.ready})
                    </button>
                    <button onClick={fetchLeads} className="p-2 hover:bg-slate-100 rounded">
                        <RefreshCw className="w-5 h-5 text-slate-500" />
                    </button>
                </div>
            </div>

            {/* 3 Panels */}
            <div className="grid grid-cols-3 gap-6">
                <div className="bg-white border-2 border-indigo-200 rounded-xl shadow">
                    <div className="bg-indigo-50 px-6 py-3 border-b">
                        <h3 className="font-bold text-indigo-900">🔄 Generation</h3>
                    </div>
                    <div className="p-6 space-y-3">
                        <div className="flex items-center justify-between mb-4">
                            <label className="text-xs font-bold text-indigo-600 uppercase">Auto-Approve</label>
                            <button
                                onClick={() => setIsAutoApproveEnabled(!isAutoApproveEnabled)}
                                className={cn(
                                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
                                    isAutoApproveEnabled ? "bg-indigo-600" : "bg-slate-200"
                                )}
                            >
                                <span
                                    className={cn(
                                        "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                                        isAutoApproveEnabled ? "translate-x-6" : "translate-x-1"
                                    )}
                                />
                            </button>
                        </div>
                        <div className="bg-slate-50 p-3 rounded border">
                            <div className="text-3xl font-bold">{stats.pending}</div>
                            <div className="text-xs text-slate-500">Pending</div>
                        </div>
                        <div className="bg-amber-50 p-3 rounded border-amber-200">
                            <div className="text-3xl font-bold text-amber-700">{stats.generating}</div>
                            <div className="text-xs text-amber-600">Processing</div>
                        </div>
                        <div className="text-sm pt-2">{isGenerating ? `⚡ Active` : "⏸ Paused"}</div>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-200 rounded-xl shadow">
                    <div className="bg-blue-50 px-6 py-3 border-b">
                        <h3 className="font-bold text-blue-900">👁 Review</h3>
                    </div>
                    <div className="p-6 space-y-3">
                        <div className="bg-blue-50 p-3 rounded border-blue-200">
                            <div className="text-3xl font-bold text-blue-700">{stats.ready}</div>
                            <div className="text-xs text-blue-600">Ready</div>
                        </div>
                        {currentReview && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => approveLead(currentReview.id, isEditing ? editBody : undefined, isEditing ? editSubject : undefined)}
                                    className="flex-1 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded font-medium text-sm flex items-center justify-center gap-1"
                                >
                                    <Check className="w-4 h-4" /> Approve
                                </button>
                                <button
                                    onClick={() => {
                                        console.log('Reject clicked for lead:', currentReview.id);
                                        rejectLead(currentReview.id);
                                    }}
                                    className="px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded font-medium text-sm flex items-center justify-center gap-1 border border-red-200"
                                >
                                    <X className="w-4 h-4" /> Reject
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                <div className="bg-white border-2 border-green-200 rounded-xl shadow">
                    <div className="bg-green-50 px-6 py-3 border-b">
                        <h3 className="font-bold text-green-900">📤 Auto-Sending</h3>
                    </div>
                    <div className="p-6 space-y-3">
                        <div className="bg-purple-50 p-3 rounded border-purple-200">
                            <div className="text-3xl font-bold text-purple-700">{stats.approved}</div>
                            <div className="text-xs text-purple-600">Queued</div>
                        </div>
                        <div className="bg-green-50 p-3 rounded border-green-200">
                            <div className="text-3xl font-bold text-green-700">{stats.sent}</div>
                            <div className="text-xs text-green-600">Sent</div>
                        </div>
                        {sendCountdown > 0 && (
                            <div className="bg-blue-50 p-3 rounded border-blue-200 text-center">
                                <div className="text-2xl font-bold text-blue-700">{sendCountdown}s</div>
                                <div className="text-xs text-blue-600">Next send...</div>
                            </div>
                        )}
                        {stats.failed > 0 && (
                            <div className="bg-red-50 p-3 rounded border-red-200">
                                <div className="text-2xl font-bold text-red-700">{stats.failed}</div>
                                <div className="text-xs text-red-600">Failed</div>
                            </div>
                        )}
                        <div className="pt-2 border-t mt-4 flex justify-center">
                            <button
                                onClick={() => setIsSendingEnabled(!isSendingEnabled)}
                                className={cn(
                                    "px-4 py-2 rounded-lg font-bold flex items-center gap-2 transition-all",
                                    isSendingEnabled
                                        ? "bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-200"
                                        : "bg-green-100 text-green-700 hover:bg-green-200 border border-green-200"
                                )}
                            >
                                {isSendingEnabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                                {isSendingEnabled ? "Pause Sending" : "Resume Sending"}
                            </button>
                        </div>
                        <div className="text-sm pt-2 text-center text-slate-600">
                            {!isSendingEnabled ? "⏸ Sending Paused" : (stats.approved > 0 ? "⚡ Auto-sending active" : stats.sent > 0 ? "✅ Complete" : "⏸ Waiting for approved")}
                        </div>
                    </div>
                </div>
            </div>

            {/* Email Preview */}
            {readyForReview.length > 0 && (
                <div className="bg-white border rounded-xl shadow-sm overflow-hidden mb-8">
                    <div className="px-6 py-3 bg-slate-50 border-b flex items-center justify-between">
                        <h3 className="font-semibold text-slate-800">Email Preview</h3>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setPreviewIndex(Math.max(0, previewIndex - 1))}
                                disabled={previewIndex === 0}
                                className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-xs font-mono">
                                {previewIndex + 1} / {readyForReview.length}
                            </span>
                            <button
                                onClick={() => setPreviewIndex(Math.min(readyForReview.length - 1, previewIndex + 1))}
                                disabled={previewIndex === readyForReview.length - 1}
                                className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {currentReview && (
                        <>
                            <div className="bg-slate-50 px-6 py-3 border-b flex justify-between items-center">
                                <div className="flex-1 mr-4">
                                    <div className="text-xs text-slate-500 mb-1 uppercase font-semibold">Subject</div>
                                    <input
                                        type="text"
                                        value={isEditing ? editSubject : (currentReview.ai_subject || "")}
                                        onChange={(e) => {
                                            if (!isEditing) {
                                                setIsEditing(true);
                                                setEditBody(currentReview.ai_body || "");
                                            }
                                            setEditSubject(e.target.value);
                                        }}
                                        className="w-full bg-transparent font-medium text-slate-900 border-none transition-all p-0 focus:ring-0 focus:outline-none"
                                        placeholder="Enter subject..."
                                    />
                                </div>
                                {isEditing && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-bold uppercase">Editing</span>
                                    </div>
                                )}
                            </div>
                            <textarea
                                value={isEditing ? editBody : (currentReview.ai_body || "")}
                                onChange={(e) => {
                                    if (!isEditing) {
                                        setIsEditing(true);
                                        setEditSubject(currentReview.ai_subject || "");
                                    }
                                    setEditBody(e.target.value);
                                }}
                                className="w-full p-6 h-[300px] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-700 border-none focus:ring-0 focus:outline-none bg-white resize-none"
                                placeholder="Type email body here..."
                            />
                        </>
                    )}
                </div>
            )}

            {/* Sent History Log */}
            <div className="bg-white border-2 border-indigo-100 rounded-xl shadow-sm overflow-hidden mb-12">
                <div className="px-6 py-4 bg-indigo-50 border-b flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                        <h3 className="font-bold text-indigo-900">Live Outreach Log</h3>
                    </div>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 border-b text-slate-500">
                            <tr>
                                <th className="px-6 py-3">Lead Info</th>
                                <th className="px-6 py-3">Outreached Email</th>
                                <th className="px-6 py-3">Timestamp</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {leads.filter(l => l.sent).length === 0 ? (
                                <tr>
                                    <td colSpan={3} className="px-6 py-8 text-center text-slate-400 italic">
                                        No emails sent yet. Once you approve leads and the timer finishes, they will appear here.
                                    </td>
                                </tr>
                            ) : (
                                leads.filter(l => l.sent).sort((a, b) => new Date(b.sent_at) - new Date(a.sent_at)).map(lead => (
                                    <tr key={lead.id} className="hover:bg-slate-50/50">
                                        <td className="px-6 py-4 w-1/4">
                                            <div className="font-semibold text-slate-900">{lead.lead_data.Name || lead.lead_data.name || 'Unknown'}</div>
                                            <div className="text-xs text-slate-500">{lead.lead_data.Email || lead.lead_data.email}</div>
                                        </td>
                                        <td className="px-6 py-4 max-w-md">
                                            <div className="text-xs space-y-1">
                                                <div className="font-bold text-slate-700 truncate">Sub: {lead.ai_subject}</div>
                                                <div className="text-slate-500 line-clamp-2">{lead.ai_body}</div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 w-48">
                                            <div className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-1 rounded w-fit">
                                                {formatTime(lead.sent_at)}
                                            </div>
                                            <div className="text-[10px] text-green-600 font-bold mt-1 uppercase">✓ Outreached</div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Rejected History Log */}
            {
                leads.filter(l => l.status === 'rejected').length > 0 && (
                    <div className="bg-white border-2 border-red-100 rounded-xl shadow-sm overflow-hidden mb-8">
                        <div className="px-6 py-4 bg-red-50 border-b flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <X className="w-4 h-4 text-red-600" />
                                <h3 className="font-bold text-red-900">Rejected Leads</h3>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="bg-slate-50 border-b text-slate-500">
                                    <tr>
                                        <th className="px-6 py-3">Lead Info</th>
                                        <th className="px-6 py-3">Last Content</th>
                                        <th className="px-6 py-3">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {leads.filter(l => l.status === 'rejected').map(lead => (
                                        <tr key={lead.id} className="hover:bg-slate-50/50">
                                            <td className="px-6 py-4 w-1/4">
                                                <div className="font-semibold text-slate-900">{lead.lead_data.Name || lead.lead_data.name || 'Unknown'}</div>
                                                <div className="text-xs text-slate-500">{lead.lead_data.Email || lead.lead_data.email}</div>
                                            </td>
                                            <td className="px-6 py-4 max-w-md">
                                                <div className="text-xs text-slate-400 italic truncate">
                                                    {lead.ai_subject || "No content generated"}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 w-48 text-red-600 font-bold text-[10px] uppercase">
                                                Rejected
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )
            }
        </div>
    );
};

export default AIPersonalizer;
