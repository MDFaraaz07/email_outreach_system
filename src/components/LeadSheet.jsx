import React, { useState, useEffect } from 'react';
import { Trash2, AlertCircle, Plus, LayoutList, MoreVertical, PenLine, X, Download, CloudOff } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabaseClient';

// Generate initial empty grid helpers
const INITIAL_ROWS = 20;
const INITIAL_COLS = 10;
const COL_HEADERS = Array.from({ length: INITIAL_COLS }, (_, i) => String.fromCharCode(65 + i));

const LeadSheet = ({ leadLists, setLeadLists, activeListId, setActiveListId, leads, headers, onUpdateList }) => {

    // Grid State
    const [grid, setGrid] = useState([]);
    const [localHeaders, setLocalHeaders] = useState([]);

    // --- EFFECT: SYNC FROM PARENT TO GRID ---
    useEffect(() => {
        const currentHeaders = (headers && headers.length > 0) ? headers : COL_HEADERS;

        let newGrid;
        if (leads && leads.length > 0) {
            newGrid = leads.map(lead => currentHeaders.map(h => lead[h] || ''));
        } else {
            newGrid = Array(INITIAL_ROWS).fill('').map(() => Array(currentHeaders.length).fill(''));
        }

        if (newGrid.length < INITIAL_ROWS) {
            const needed = INITIAL_ROWS - newGrid.length;
            for (let i = 0; i < needed; i++) newGrid.push(Array(currentHeaders.length).fill(''));
        }

        setGrid(newGrid);
        setLocalHeaders(currentHeaders);
    }, [leads, headers, activeListId]);


    // --- HANDLERS: GRID EDITING ---
    const syncToParent = (newGrid, newHeaders) => {
        const newLeadsData = newGrid.map((row) => {
            const lead = {};
            newHeaders.forEach((header, i) => {
                lead[header] = row[i] || '';
            });
            return lead;
        }).filter(l => Object.values(l).some(v => v.trim() !== ''));

        if (onUpdateList) {
            onUpdateList(newLeadsData, newHeaders);
        } else {
            console.error("onUpdateList prop missing in LeadSheet");
        }

        setGrid(newGrid);
        setLocalHeaders(newHeaders);
    };

    const handlePaste = (e, startRow, startCol) => {
        e.preventDefault();
        const clipboardData = e.clipboardData || window.clipboardData;
        const pastedData = clipboardData.getData('Text');
        const rows = pastedData.trim().split(/\r\n|\n|\r/).map(row => row.split('\t'));
        if (rows.length === 0) return;

        if (startRow === 0 && rows.length > 1) {
            const newHeaders = rows[0].map(h => h.trim());
            const dataRows = rows.slice(1);
            let newGrid = grid.map(r => [...r]);

            const requiredRows = dataRows.length;
            while (newGrid.length < requiredRows) newGrid.push(Array(newHeaders.length).fill(''));

            newGrid = newGrid.map(r => {
                const row = [...r];
                while (row.length < newHeaders.length) row.push('');
                return row.slice(0, newHeaders.length);
            });

            dataRows.forEach((row, rIdx) => {
                row.forEach((cell, cIdx) => {
                    if (newGrid[rIdx] && cIdx < newHeaders.length) newGrid[rIdx][cIdx] = cell.trim();
                });
            });

            syncToParent(newGrid, newHeaders);
            return;
        }

        const newGrid = grid.map(r => [...r]);
        let currentHeaders = [...localHeaders];
        const requiredRows = startRow + rows.length;
        const requiredCols = startCol + (rows[0]?.length || 0);

        while (newGrid.length < requiredRows) newGrid.push(Array(currentHeaders.length).fill(''));

        if (requiredCols > currentHeaders.length) {
            const extra = requiredCols - currentHeaders.length;
            for (let i = 0; i < extra; i++) currentHeaders.push(`Col ${currentHeaders.length + 1}`);
            newGrid.forEach(r => { while (r.length < currentHeaders.length) r.push(''); });
        }

        rows.forEach((row, rIdx) => {
            row.forEach((cell, cIdx) => {
                if (newGrid[startRow + rIdx]) newGrid[startRow + rIdx][startCol + cIdx] = cell.trim();
            });
        });

        syncToParent(newGrid, currentHeaders);
    };

    const handleCellChange = (r, c, val) => {
        const newGrid = [...grid];
        newGrid[r][c] = val;
        syncToParent(newGrid, localHeaders);
    };

    const handleHeaderChange = (c, val) => {
        const newHeaders = [...localHeaders];
        newHeaders[c] = val;
        syncToParent(grid, newHeaders);
    };

    const addRow = () => syncToParent([...grid, Array(localHeaders.length).fill('')], localHeaders);
    const addColumn = () => {
        const newHeaders = [...localHeaders, `Col ${localHeaders.length + 1}`];
        const newGrid = grid.map(r => [...r, '']);
        syncToParent(newGrid, newHeaders);
    };
    const clearSheet = () => {
        const empty = Array(INITIAL_ROWS).fill('').map(() => Array(localHeaders.length).fill(''));
        syncToParent(empty, localHeaders);
    };


    // --- LIST MANAGEMENT (SUPABASE) ---
    const createNewList = async () => {
        const { data: user } = await supabase.auth.getUser();
        if (!user) return;

        const { data: newList, error } = await supabase
            .from('lists')
            .insert({ name: `List ${leadLists.length + 1}`, headers: [], user_id: user.user.id })
            .select()
            .single();

        if (newList) {
            setLeadLists([...leadLists, { ...newList, data: [] }]);
            setActiveListId(newList.id);
        }
    };

    const deleteList = async (id, e) => {
        e.stopPropagation();
        if (confirm("Permanently delete this list and all its data?")) {
            await supabase.from('lists').delete().eq('id', id);

            const newLists = leadLists.filter(l => l.id !== id);
            setLeadLists(newLists);
            if (activeListId === id && newLists.length > 0) setActiveListId(newLists[0].id);
        }
    };

    const renameList = async (id, newName) => {
        setLeadLists(leadLists.map(l => l.id === id ? { ...l, name: newName } : l));
        // Debounce or Blur logic is better, but this simple version works for now
        await supabase.from('lists').update({ name: newName }).eq('id', id);
    };

    const downloadCSV = () => {
        if (!leads || leads.length === 0) return alert("List is empty");
        const headersStr = headers.join(',');
        const rowsStr = leads.map(row => headers.map(h => `"${row[h] || ''}"`).join(',')).join('\n');
        const csvContent = "data:text/csv;charset=utf-8," + headersStr + "\n" + rowsStr;
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `outreach_export_${new Date().toISOString()}.csv`);
        document.body.appendChild(link);
        link.click();
    };


    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-6 h-[calc(100vh-140px)]">

            {/* --- SIDEBAR --- */}
            <div className="w-64 flex-shrink-0 flex flex-col bg-card border border-border rounded-xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between bg-muted/30">
                    <span className="font-semibold text-sm">Active Lists</span>
                    <button onClick={createNewList} className="p-1 hover:bg-primary/10 hover:text-primary rounded-md transition-colors">
                        <Plus className="w-4 h-4" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {leadLists.map(list => (
                        <div
                            key={list.id}
                            onClick={() => setActiveListId(list.id)}
                            className={cn(
                                "group flex items-center justify-between px-3 py-2 rounded-lg text-sm cursor-pointer transition-all",
                                activeListId === list.id
                                    ? "bg-primary text-primary-foreground shadow-md shadow-primary/20 font-medium"
                                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <div className="flex items-center gap-2 truncate">
                                <LayoutList className="w-4 h-4 opacity-70" />
                                <input
                                    className={cn(
                                        "bg-transparent outline-none w-full truncate cursor-pointer",
                                        activeListId === list.id ? "placeholder-primary-foreground/50" : ""
                                    )}
                                    value={list.name}
                                    onChange={(e) => renameList(list.id, e.target.value)}
                                    onFocus={(e) => e.target.select()}
                                />
                            </div>
                            <button
                                onClick={(e) => deleteList(list.id, e)}
                                className={cn(
                                    "opacity-0 group-hover:opacity-100 p-1 rounded-md transition-opacity",
                                    activeListId === list.id ? "hover:bg-primary-foreground/20 text-primary-foreground" : "hover:bg-red-100 text-red-500"
                                )}
                                title="Delete from Cloud"
                            >
                                <Trash2 className="w-3 h-3" />
                            </button>
                        </div>
                    ))}
                </div>
            </div>

            {/* --- MAIN GRID AREA --- */}
            <div className="flex-1 flex flex-col min-w-0 bg-card border border-border rounded-xl shadow-sm overflow-hidden h-full">
                <div className="p-4 border-b border-border flex items-center justify-between bg-white text-slate-900">
                    <div className="flex items-center gap-2">
                        <h2 className="text-lg font-bold tracking-tight text-slate-900">Active: {leadLists.find(l => l.id === activeListId)?.name}</h2>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                            {leads?.length || 0} Rows
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={downloadCSV}
                            className="text-xs px-3 py-1.5 border border-slate-200 rounded-md hover:bg-slate-50 hover:text-blue-600 hover:border-blue-200 transition-colors flex items-center gap-1 text-slate-500"
                            title="Export to CSV"
                        >
                            <Download className="w-3 h-3" />
                            Export
                        </button>
                        <button
                            onClick={clearSheet}
                            className="text-xs px-3 py-1.5 border border-slate-200 rounded-md hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors flex items-center gap-1 text-slate-500"
                            title="Clear cells (keeps list)"
                        >
                            <CloudOff className="w-3 h-3" />
                            Clear Data
                        </button>
                    </div>
                </div>

                <div className="flex-1 overflow-auto bg-slate-50 dark:bg-slate-900/50">
                    {/* The Table */}
                    <div className="inline-block min-w-full align-middle">
                        <table className="border-collapse w-full">
                            <thead className="sticky top-0 z-10 shadow-sm">
                                <tr>
                                    <th className="w-10 bg-slate-800 text-slate-300 border-b border-r border-slate-700"></th>
                                    {localHeaders.map((h, c) => (
                                        <th key={c} className="p-0 border-r border-b border-slate-300 bg-slate-100 min-w-[120px]">
                                            <input
                                                className="w-full px-2 py-2 bg-slate-100 text-slate-700 text-xs font-bold text-center uppercase border-none outline-none focus:bg-blue-50 focus:text-blue-700"
                                                value={h}
                                                onChange={(e) => handleHeaderChange(c, e.target.value)}
                                            />
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {grid.map((row, r) => (
                                    <tr key={r} className="bg-white dark:bg-slate-950">
                                        <td className="sticky left-0 bg-slate-50 w-10 text-slate-500 text-[10px] text-center font-mono border-r border-b border-slate-200 select-none">
                                            {r + 1}
                                        </td>
                                        {row.map((cell, c) => (
                                            <td key={`${r}-${c}`} className="p-0 border-r border-b border-border min-w-[120px]">
                                                <input
                                                    className="w-full h-full px-2 py-1.5 border-none outline-none bg-white text-black font-medium text-sm focus:bg-blue-50 focus:ring-1 focus:ring-inset focus:ring-blue-500"
                                                    value={cell}
                                                    onChange={(e) => handleCellChange(r, c, e.target.value)}
                                                    onPaste={(e) => handlePaste(e, r, c)}
                                                    spellCheck={false}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div className="p-2 border-t border-border bg-white flex justify-center gap-3">
                    <button onClick={addRow} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition-colors px-3 py-1.5 rounded-md">
                        <Plus className="w-3 h-3" /> Add Row
                    </button>
                    <div className="w-px h-6 bg-slate-200" />
                    <button onClick={addColumn} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition-colors px-3 py-1.5 rounded-md">
                        <Plus className="w-3 h-3" /> Add Column
                    </button>
                </div>
            </div>
        </motion.div>
    );
};

export default LeadSheet;
