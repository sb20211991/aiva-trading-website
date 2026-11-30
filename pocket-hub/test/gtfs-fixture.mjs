/* Test helper: a small GTFS feed near Thurrock with known answers (bus 100 Grays -> Lakeside, a walk to the rail
   halt, a train to Basildon; weekday and Sunday services, 25 Dec exceptions; one stop outside the area). */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
export const files = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\nFE,First Essex,https://x,Europe/London\nGA,Greater Anglia,https://y,Europe/London\n',
  'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon,stop_code\nA,Grays Station,51.4760,0.3220,A1\nB,Chafford Hundred,51.4860,0.2900,\nC,Lakeside Bus Station,51.4880,0.2830,\nC2,"Lakeside, Rail Halt",51.4885,0.2840,\nD,"Basildon",51.5680,0.4570,\nX,Far Away,55.9,-3.2,\n',
  'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\nR100,FE,100,Grays - Lakeside,3,ff0000\nRT,GA,,Lakeside - Basildon,2,\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign\nR100,WK,b1,Lakeside\nR100,WK,b2,Lakeside\nRT,WK,t1,Basildon\nRT,WK,t2,Basildon\nRT,SUN,t3,Basildon\n',
  'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\n' +
    'b1,08:00:00,08:00:00,A,1,0,0\nb1,08:10:00,08:10:00,B,2,0,0\nb1,08:20:00,08:20:00,C,3,0,0\n' +
    'b2,08:30:00,08:30:00,A,1,0,0\nb2,08:40:00,08:40:00,B,2,0,0\nb2,08:50:00,08:50:00,C,3,0,0\n' +
    't1,08:40:00,08:40:00,C2,1,0,0\nt1,09:00:00,09:00:00,D,2,0,0\nt1,25:10:00,25:10:00,X,3,0,0\n' +
    't2,09:10:00,09:10:00,C2,1,0,0\nt2,09:30:00,09:30:00,D,2,0,0\n' +
    't3,10:00:00,10:00:00,C2,1,0,0\nt3,10:20:00,10:20:00,D,2,0,0\n',
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20260101,20271231\nSUN,0,0,0,0,0,0,1,20260101,20271231\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nWK,20261225,2\nSUN,20261225,1\n'
};
export async function writeGtfs(dir) { for (const [n, c] of Object.entries(files)) await writeFile(path.join(dir, n), c); }
