import {createClient} from 'npm:@supabase/supabase-js@2.118.0';
import {createM360Handler} from './handler.ts';
Deno.serve(createM360Handler(createClient,key=>Deno.env.get(key)));
