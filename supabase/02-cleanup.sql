-- Run in the SQL Editor after 01-together.sql. Expiry is enforced on reads
-- immediately; this scheduled job physically deletes expired rows and photos.
create extension if not exists pg_cron;
select cron.schedule('squish-expire-rooms', '*/10 * * * *', $job$
  delete from squish_private.rooms where expires_at <= now();
  delete from squish_private.creations where created_at < now() - interval '1 day';
$job$);
