-- Run the deterioration check every hour (each user's date follows their own timezone).
create extension if not exists pg_cron;
select cron.schedule('awakening-deterioration', '7 * * * *', 'select public.run_all_deterioration()');
