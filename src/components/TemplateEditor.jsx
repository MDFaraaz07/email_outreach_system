import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { FileText, Plus, LayoutTemplate, X } from 'lucide-react';
import { cn } from '../lib/utils';

import { supabase } from '../lib/supabaseClient';

const TemplateEditor = ({ templates, setTemplates, activeTemplateId, setActiveTemplateId, template, setTemplate, headers }) => {
    const bodyRef = useRef(null);

    // --- TEMPLATE MANAGEMENT ---
    const createNewTemplate = async () => {
        const { data: user } = await supabase.auth.getUser();
        if (!user) return;

        const { data: newTemplate, error } = await supabase
            .from('templates')
            .insert({
                name: `Template ${templates.length + 1}`,
                subject: '',
                body: '',
                user_id: user.user.id
            })
            .select()
            .single();

        if (newTemplate) {
            setTemplates([...templates, newTemplate]);
            setActiveTemplateId(newTemplate.id);
        }
    };

    const deleteTemplate = async (id, e) => {
        e.stopPropagation();
        if (templates.length <= 1) return alert("You must have at least one template.");

        if (confirm("Delete this template?")) {
            await supabase.from('templates').delete().eq('id', id);

            const newTemps = templates.filter(t => t.id !== id);
            setTemplates(newTemps);
            if (activeTemplateId === id) setActiveTemplateId(newTemps[0].id);
        }
    };

    const renameTemplate = async (id, newName) => {
        // Optimistic update
        setTemplates(templates.map(t => t.id === id ? { ...t, name: newName } : t));
        // Cloud update
        await supabase.from('templates').update({ name: newName }).eq('id', id);
    };


    // --- EDITOR HANDLERS ---
    const insertVariable = (variable, field) => {
        const textToInsert = `{{${variable}}}`;

        if (field === 'subject') {
            const newSubject = template.subject + textToInsert;
            setTemplate({ subject: newSubject });
        } else {
            const cursorData = getCursorPosition(bodyRef.current);
            const newBody =
                template.body.substring(0, cursorData.start) +
                textToInsert +
                template.body.substring(cursorData.end);

            setTemplate({ body: newBody });

            setTimeout(() => {
                if (bodyRef.current) {
                    bodyRef.current.focus();
                    bodyRef.current.setSelectionRange(cursorData.start + textToInsert.length, cursorData.start + textToInsert.length);
                }
            }, 0);
        }
    };

    const getCursorPosition = (el) => {
        return {
            start: el.selectionStart || 0,
            end: el.selectionEnd || 0
        };
    };

    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-6 h-[calc(100vh-140px)]">

            {/* --- SIDEBAR --- */}
            <div className="w-64 flex-shrink-0 flex flex-col bg-card border border-border rounded-xl shadow-sm overflow-hidden h-full">
                <div className="p-4 border-b border-border flex items-center justify-between bg-muted/30">
                    <span className="font-semibold text-sm">Templates</span>
                    <button onClick={createNewTemplate} className="p-1 hover:bg-primary/10 hover:text-primary rounded-md transition-colors">
                        <Plus className="w-4 h-4" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {templates.map(t => (
                        <div
                            key={t.id}
                            onClick={() => setActiveTemplateId(t.id)}
                            className={cn(
                                "group flex items-center justify-between px-3 py-2 rounded-lg text-sm cursor-pointer transition-all",
                                activeTemplateId === t.id
                                    ? "bg-primary text-primary-foreground shadow-md shadow-primary/20 font-medium"
                                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <div className="flex items-center gap-2 truncate">
                                <LayoutTemplate className="w-4 h-4 opacity-70" />
                                <input
                                    className={cn(
                                        "bg-transparent outline-none w-full truncate cursor-pointer mr-2",
                                        activeTemplateId === t.id ? "placeholder-primary-foreground/50" : ""
                                    )}
                                    value={t.name}
                                    onChange={(e) => renameTemplate(t.id, e.target.value)}
                                    onFocus={(e) => e.target.select()}
                                />
                            </div>
                            <button
                                onClick={(e) => deleteTemplate(t.id, e)}
                                className={cn(
                                    "opacity-0 group-hover:opacity-100 p-1 rounded-md transition-opacity",
                                    activeTemplateId === t.id ? "hover:bg-primary-foreground/20 text-primary-foreground" : "hover:bg-red-100 text-red-500"
                                )}
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    ))}
                </div>
            </div>

            {/* --- EDITOR AREA --- */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-6 h-full min-h-0 overflow-y-auto">
                <div className="lg:col-span-2 space-y-4">
                    <div className="bg-card border border-border rounded-xl p-6 shadow-sm">
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Subject Line</label>
                                <input
                                    type="text"
                                    value={template.subject}
                                    onChange={(e) => setTemplate({ subject: e.target.value })}
                                    placeholder="Ex: Opportunity for {{Company}}"
                                    className="w-full px-4 py-2 rounded-md bg-background border border-input focus:ring-1 focus:ring-primary transition-all outline-none font-medium"
                                />
                            </div>

                            <div className="space-y-2">
                                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Email Body</label>
                                <textarea
                                    ref={bodyRef}
                                    value={template.body}
                                    onChange={(e) => setTemplate({ body: e.target.value })}
                                    placeholder="Hi {{Name}}..."
                                    className="w-full h-[500px] px-4 py-3 rounded-md bg-background border border-input focus:ring-1 focus:ring-primary transition-all outline-none resize-none font-sans leading-relaxed text-sm"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* Variables Sidebar */}
                <div className="space-y-4">
                    <div className="bg-card rounded-xl p-4 border border-border shadow-sm sticky top-0">
                        <div className="flex items-center gap-2 mb-4 text-primary">
                            <FileText className="w-4 h-4" />
                            <h3 className="font-semibold text-sm">Available Variables</h3>
                        </div>

                        {headers && headers.length > 0 ? (
                            <div className="space-y-3">
                                <p className="text-xs text-muted-foreground">Click to insert:</p>
                                <div className="flex flex-wrap gap-2">
                                    {headers.map((header) => (
                                        <button
                                            key={header}
                                            onClick={() => insertVariable(header, 'body')}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-secondary text-secondary-foreground text-xs font-medium rounded-md hover:bg-secondary/80 transition-colors border border-transparent hover:border-primary/20"
                                        >
                                            <Plus className="w-3 h-3" />
                                            {header}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="text-center py-8 text-muted-foreground">
                                <p className="text-sm">No variables found.</p>
                                <p className="text-xs mt-1">Select a List in "Data Source" first.</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </motion.div>
    );
};

export default TemplateEditor;
