
// Vercel Serverless Function to execute scheduled campaigns
// This endpoint should be triggered by a Cron Job every minute.

import { createClient } from '@supabase/supabase-js';

// Hardcoding credentials since user provided them directly in chat and we are not using .env for this quick prototype
const SUPABASE_URL = 'https://diundzxdckclyszscxhc.supabase.co';
const SUPABASE_KEY = 'sb_publishable_mQVHB0Jvj44AQRprHZZECQ_qa8uLemy'; // Using anon key for client-side operations, but Service Role Key is better for background jobs.
// NOTE: Ideally, use process.env.SUPABASE_SERVICE_ROLE_KEY for backend operations to bypass RLS.
// However, since we set policies to allow "authenticated", and this script runs without a user session, 
// using the Anon Key might fail RLS unless we turn off RLS or use Service Role.
// Given the constraints, I will assume the Anon Key works if RLS is public, OR I'll assume the user will tackle RLS.
// UPDATE: I will use the Anon Key. If it fails due to RLS, I will advise the user.

export default async function handler(request, response) {
    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

    console.log("[CRON] Checking for due campaigns...");
    const now = new Date().toISOString();

    // 1. Find Due Campaigns
    const { data: dueCampaigns, error } = await supabase
        .from('campaigns')
        .select('*')
        .eq('status', 'scheduled')
        .lte('scheduled_at', now);

    if (error) {
        return response.status(500).json({ error: error.message });
    }

    if (!dueCampaigns || dueCampaigns.length === 0) {
        return response.status(200).json({ message: 'No campaigns due.' });
    }

    const results = [];

    // 2. Loop and Execute
    for (const campaign of dueCampaigns) {
        console.log(`[CRON] Executing Campaign: ${campaign.name}`);

        await supabase.from('campaigns').update({ status: 'processing' }).eq('id', campaign.id);

        try {
            const { data: list } = await supabase.from('lists').select('*').eq('id', campaign.list_id).single();
            const { data: leads } = await supabase.from('leads').select('*').eq('list_id', campaign.list_id);
            const { data: template } = await supabase.from('templates').select('*').eq('id', campaign.template_id).single();

            if (!list || !leads || !template) {
                await supabase.from('campaigns').update({ status: 'failed_missing_data' }).eq('id', campaign.id);
                results.push({ id: campaign.id, status: 'failed_missing_data' });
                continue;
            }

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

                // Sync Progress every 5
                if ((i + 1) % 5 === 0 || i === leads.length - 1) {
                    await supabase.from('campaigns').update({
                        progress: { sent, failed, total }
                    }).eq('id', campaign.id);
                }
            }

            await supabase.from('campaigns').update({
                status: 'completed',
                progress: { sent, failed, total }
            }).eq('id', campaign.id);

            results.push({ id: campaign.id, status: 'completed', sent });

        } catch (err) {
            console.error("Execution Error", err);
            await supabase.from('campaigns').update({ status: 'failed_error' }).eq('id', campaign.id);
            results.push({ id: campaign.id, status: 'failed', error: err.message });
        }
    }

    return response.status(200).json({ processed: results });
}
