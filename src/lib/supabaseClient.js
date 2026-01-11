
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://diundzxdckclyszscxhc.supabase.co'
const supabaseKey = 'sb_publishable_mQVHB0Jvj44AQRprHZZECQ_qa8uLemy' // In a real app this should be in .env, but for speed we hardcode as requested

export const supabase = createClient(supabaseUrl, supabaseKey)
