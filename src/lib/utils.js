import { clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
    return twMerge(clsx(inputs))
}

export function formatDate(dateString) {
    if (!dateString) return "";
    const date = typeof dateString === 'string' && !dateString.includes('Z') && !dateString.includes('+')
        ? new Date(dateString.replace(' ', 'T') + 'Z')
        : new Date(dateString);

    return new Intl.DateTimeFormat('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hour12: true,
        timeZone: 'Asia/Kolkata'
    }).format(date);
}

export function formatTime(dateString) {
    if (!dateString) return "";
    const date = typeof dateString === 'string' && !dateString.includes('Z') && !dateString.includes('+')
        ? new Date(dateString.replace(' ', 'T') + 'Z')
        : new Date(dateString);

    return new Intl.DateTimeFormat('en-IN', {
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: true,
        timeZone: 'Asia/Kolkata'
    }).format(date);
}
