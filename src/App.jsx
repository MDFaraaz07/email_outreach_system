import React, { useState, useEffect } from 'react';
import LeadSheet from './components/LeadSheet';
import TemplateEditor from './components/TemplateEditor';
import OutreachManager from './components/OutreachManager';
import LoginScreen from './components/LoginScreen';
import CampaignScheduler from './components/CampaignScheduler';
import CampaignHistory from './components/CampaignHistory';
import AIPersonalizer from './components/AIPersonalizer';
import { Users, Mail, Send, LogOut, Loader2, CalendarClock, History, Sparkles } from 'lucide-react';
import { cn } from './lib/utils';
import { supabase } from './lib/supabaseClient';
import logo from './assets/logo.png';

function App() {
    const [session, setSession] = useState(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('leads');

    // --- SUPABASE STATE ---
    const [leadLists, setLeadLists] = useState([]);
    const [templates, setTemplates] = useState([]);
    const [activeListId, setActiveListId] = useState(null);
    const [activeTemplateId, setActiveTemplateId] = useState(null);
    const [migrating, setMigrating] = useState(false);

    // 1. Auth & Initial Load
    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            setLoading(false);
            if (session) {
                fetchData(session.user.id);
            }
        });

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session);
            if (session) fetchData(session.user.id);
            else {
                setLeadLists([]);
                setTemplates([]);
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    // 2. Fetch Data from Supabase
    const fetchData = async (userId) => {
        // Fetch Lists
        const { data: lists, error: listError } = await supabase
            .from('lists')
            .select('*')
            .order('created_at', { ascending: true });

        // Fetch Templates
        const { data: temps, error: tempError } = await supabase
            .from('templates')
            .select('*')
            .order('created_at', { ascending: true });

        if (!listError && lists && lists.length > 0) {

            // For each list, fetch its leads (Active Leads)
            const { data: allLeads } = await supabase.from('leads').select('*');

            const hydratedLists = lists.map(list => ({
                ...list,
                // Join leads to list
                data: allLeads ? allLeads.filter(l => l.list_id === list.id).map(l => l.data) : []
            }));

            setLeadLists(hydratedLists);
            setActiveListId(hydratedLists[0]?.id);
        } else {
            // If NO cloud data, check migration
            checkForMigration(userId);
        }

        if (!tempError && temps && temps.length > 0) {
            setTemplates(temps);
            setActiveTemplateId(temps[0]?.id);
        }
    };

    // 3. MIGRATION LOGIC (Local -> Cloud)
    const checkForMigration = async (userId) => {
        const localLists = localStorage.getItem('outreach_lead_lists');
        const localTemps = localStorage.getItem('outreach_templates');
        const isMigrated = localStorage.getItem('supa_migrated');

        if ((localLists || localTemps) && !isMigrated) {
            setMigrating(true);
            try {
                // Migrate Lists
                if (localLists) {
                    const parsedLists = JSON.parse(localLists);
                    for (const list of parsedLists) {
                        // 1. Create List
                        const { data: newList, error } = await supabase
                            .from('lists')
                            .insert({ name: list.name, headers: list.headers || [], user_id: userId })
                            .select()
                            .single();

                        if (newList) {
                            // 2. Insert Leads
                            if (list.data && list.data.length > 0) {
                                const leadsToInsert = list.data.map(row => ({
                                    list_id: newList.id,
                                    data: row
                                }));
                                await supabase.from('leads').insert(leadsToInsert);
                            }
                        }
                    }
                }

                // Migrate Templates
                if (localTemps) {
                    const parsedTemps = JSON.parse(localTemps);
                    const tempsToInsert = parsedTemps.map(t => ({
                        name: t.name,
                        subject: t.subject,
                        body: t.body,
                        user_id: userId
                    }));
                    await supabase.from('templates').insert(tempsToInsert);
                }

                // Mark Done
                localStorage.setItem('supa_migrated', 'true');
                // Re-fetch
                await fetchData(userId);

            } catch (err) {
                console.error("Migration failed", err);
            } finally {
                setMigrating(false);
            }
        } else {
            // New User (No local data, no cloud data) -> Create Default
            await createDefaultList(userId);
        }
    };

    const createDefaultList = async (userId) => {
        const { data: newList } = await supabase
            .from('lists')
            .insert({ name: 'My First List', headers: [], user_id: userId })
            .select()
            .single();
        if (newList) {
            setLeadLists([{ ...newList, data: [] }]);
            setActiveListId(newList.id);
        }

        const { data: newTemp } = await supabase
            .from('templates')
            .insert({ name: 'Default Template', subject: '', body: '', user_id: userId })
            .select()
            .single();
        if (newTemp) {
            setTemplates([newTemp]);
            setActiveTemplateId(newTemp.id);
        }
    };

    // --- UPDATERS (Cloud Sync) ---
    const updateActiveList = async (newData, newHeaders) => {
        if (!activeListId) return;
        setLeadLists(prev => prev.map(l => l.id === activeListId ? { ...l, data: newData, headers: newHeaders } : l));
        await supabase.from('lists').update({ headers: newHeaders }).eq('id', activeListId);
        await supabase.from('leads').delete().eq('list_id', activeListId);
        if (newData.length > 0) {
            const leadsPayload = newData.map(row => ({
                list_id: activeListId,
                data: row
            }));
            await supabase.from('leads').insert(leadsPayload);
        }
    };

    const updateActiveTemplate = async (newTemplateData) => {
        if (!activeTemplateId) return;
        setTemplates(prev => prev.map(t => t.id === activeTemplateId ? { ...t, ...newTemplateData } : t));
        await supabase.from('templates').update(newTemplateData).eq('id', activeTemplateId);
    };

    const handleLogout = async () => {
        await supabase.auth.signOut();
    };

    const handleAICompletion = async (action, listId, templateId) => {
        // Refresh data to see the new list/template
        await fetchData(session.user.id);

        // select them
        setActiveListId(listId);
        setActiveTemplateId(templateId);

        // redirect
        if (action === 'manual') setActiveTab('outreach');
        else if (action === 'schedule') setActiveTab('scheduler');
    };


    // --- BACKGROUND CAMPAIGN RUNNER ---
    useEffect(() => {
        if (!session) return;

        const runCampaignCheck = async () => {
            console.log("Checking for due campaigns...");
            const now = new Date().toISOString();

            // 1. Find Due Campaigns
            const { data: dueCampaigns, error } = await supabase
                .from('campaigns')
                .select('*')
                .eq('status', 'scheduled')
                .lte('scheduled_at', now);

            if (dueCampaigns && dueCampaigns.length > 0) {
                for (const campaign of dueCampaigns) {
                    await executeCampaign(campaign);
                }
            }
        };

        const executeCampaign = async (campaign) => {
            console.log(`Executing Campaign: ${campaign.name}`);

            // A. Update Status to 'processing'
            await supabase.from('campaigns').update({ status: 'processing' }).eq('id', campaign.id);

            // B. Fetch Data
            try {
                const { data: list } = await supabase.from('lists').select('*').eq('id', campaign.list_id).single();
                const { data: leads } = await supabase.from('leads').select('*').eq('list_id', campaign.list_id);
                const { data: template } = await supabase.from('templates').select('*').eq('id', campaign.template_id).single();

                if (!list || !leads || !template) {
                    await supabase.from('campaigns').update({ status: 'failed_missing_data' }).eq('id', campaign.id);
                    return;
                }

                // C. Processing Loop
                const webhookUrl = "https://n8n-yhmihuaj.us-west-1.clawcloudrun.com/webhook/email-on";
                const mapping = campaign.mapping || {};
                let sent = 0;
                let failed = 0;
                const total = leads.length;

                const merge = (text, leadData) => {
                    let res = text || '';
                    Object.keys(mapping).forEach(templateVar => {
                        const mappedHeader = mapping[templateVar];
                        const val = leadData[mappedHeader] || '';
                        res = res.replace(new RegExp(`{{${templateVar}}}`, 'g'), val);
                    });
                    return res;
                };

                for (let i = 0; i < leads.length; i++) {
                    const lead = leads[i];
                    const leadData = lead.data;
                    const payload = {
                        ...leadData,
                        _email_subject: merge(template.subject, leadData),
                        _email_body: merge(template.body, leadData),
                        _campaign_id: campaign.id
                    };

                    try {
                        await fetch(webhookUrl, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload)
                        });
                        sent++;
                    } catch (e) {
                        console.error("Webhook Error", e);
                        failed++;
                    }

                    // Sync Progress Checkpoint
                    if ((i + 1) % 5 === 0 || i === leads.length - 1) {
                        await supabase.from('campaigns').update({
                            progress: { sent, failed, total }
                        }).eq('id', campaign.id);
                    }

                    await new Promise(r => setTimeout(r, 100));
                }

                // D. Mark Complete
                await supabase.from('campaigns').update({
                    status: 'completed',
                    progress: { sent, failed, total }
                }).eq('id', campaign.id);

                alert(`Campaign "${campaign.name}" finished executing!`);

            } catch (err) {
                console.error("Campaign Execution Error", err);
                await supabase.from('campaigns').update({ status: 'failed_error' }).eq('id', campaign.id);
            }
        };

        const interval = setInterval(runCampaignCheck, 60000); // Check every minute
        return () => clearInterval(interval);
    }, [session]);


    // --- RENDER ---

    if (loading) return <div className="h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>;

    if (!session) return <LoginScreen />;

    if (migrating) return (
        <div className="h-screen flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-12 h-12 animate-spin text-blue-600" />
            <h2 className="text-xl font-semibold">Migrating your data to the Cloud...</h2>
        </div>
    );

    const activeList = leadLists.find(l => l.id === activeListId) || leadLists[0] || { data: [], headers: [] };
    const activeTemplate = templates.find(t => t.id === activeTemplateId) || templates[0] || { subject: '', body: '' };

    return (
        <div className="min-h-screen bg-background font-sans text-foreground flex flex-col">
            {/* Header */}
            <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
                <div className="max-w-screen-2xl mx-auto px-4 h-14 flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold">
                        <img src={logo} alt="Wizyn" className="h-8 w-auto object-contain mr-1" />
                        <span className="text-lg tracking-tight font-bold">Outreach Pro</span>
                        <span className="ml-2 px-2 py-0.5 bg-green-100 text-green-700 text-xs rounded-full border border-green-200 font-medium flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Cloud Active
                        </span>
                    </div>

                    <nav className="flex items-center gap-1">
                        <button onClick={() => setActiveTab('leads')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'leads' ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                            <Users className="w-4 h-4" /> Data Sources
                        </button>
                        <button onClick={() => setActiveTab('template')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'template' ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                            <Mail className="w-4 h-4" /> Templates
                        </button>
                        <button onClick={() => setActiveTab('outreach')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'outreach' ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                            <Send className="w-4 h-4" /> Campaign
                        </button>
                        <button onClick={() => setActiveTab('scheduler')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'scheduler' ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                            <CalendarClock className="w-4 h-4" /> Scheduler
                        </button>
                        <button onClick={() => setActiveTab('ai_reach')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'ai_reach' ? "bg-indigo-50 text-indigo-700 border border-indigo-100" : "text-muted-foreground hover:text-indigo-600")}>
                            <Sparkles className="w-4 h-4" /> AI Reach
                        </button>
                        <button onClick={() => setActiveTab('history')} className={cn("flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors", activeTab === 'history' ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                            <History className="w-4 h-4" /> History
                        </button>
                        <div className="w-px h-6 bg-border mx-2"></div>
                        <button onClick={handleLogout} className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-red-500 hover:bg-red-50 transition-colors">
                            <LogOut className="w-4 h-4" />
                        </button>
                    </nav>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 max-w-7xl mx-auto w-full p-6">
                <div className="transition-all duration-300 ease-in-out">
                    <div className={cn(activeTab !== 'leads' && "hidden")}>
                        <LeadSheet
                            leadLists={leadLists}
                            setLeadLists={setLeadLists}
                            activeListId={activeListId}
                            setActiveListId={setActiveListId}
                            leads={activeList.data || []}
                            headers={activeList.headers || []}
                            onUpdateList={updateActiveList}
                        />
                    </div>
                    <div className={cn(activeTab !== 'template' && "hidden")}>
                        <TemplateEditor
                            templates={templates}
                            setTemplates={setTemplates}
                            activeTemplateId={activeTemplateId}
                            setActiveTemplateId={setActiveTemplateId}
                            template={activeTemplate}
                            setTemplate={updateActiveTemplate}
                            headers={activeList.headers || []}
                        />
                    </div>
                    <div className={cn(activeTab !== 'outreach' && "hidden")}>
                        <OutreachManager
                            leads={activeList.data || []}
                            headers={activeList.headers || []}
                            template={activeTemplate}
                        />
                    </div>
                    <div className={cn(activeTab !== 'scheduler' && "hidden")}>
                        <CampaignScheduler
                            leadLists={leadLists}
                            templates={templates}
                        />
                    </div>
                    <div className={cn(activeTab !== 'ai_reach' && "hidden")}>
                        <AIPersonalizer
                            onComplete={handleAICompletion}
                        />
                    </div>
                    <div className={cn(activeTab !== 'history' && "hidden")}>
                        <CampaignHistory />
                    </div>
                </div>
            </main>
        </div>
    );
}

export default App;
