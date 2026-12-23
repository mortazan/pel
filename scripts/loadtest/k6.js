// تست بار با k6 (https://k6.io). مثال:
//   k6 run -e BASE=https://staging.example.com -e SEEDED=1000000 -e RATE=300 scripts/loadtest/k6.js
// RATE = تعداد درخواست در ثانیه در اوج؛ برای هدف شما ابتدا از ۳۰۰ شروع کنید و پله‌پله بالا ببرید.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE || 'http://localhost:3000';
const N = parseInt(__ENV.SEEDED || '1000000');
const RATE = parseInt(__ENV.RATE || '300');

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-arrival-rate', startRate: 10, timeUnit: '1s', preAllocatedVUs: 200, maxVUs: 4000,
      stages: [
        { target: RATE / 4, duration: '1m' }, { target: RATE, duration: '3m' },
        { target: RATE, duration: '5m' }, { target: 0, duration: '30s' },
      ],
    },
  },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<800', 'p(99)<2000'] },
};

const rnd = (n) => 1 + Math.floor(Math.random() * n);
// بیشتر کاربران آثار محبوب را می‌بینند (توزیع نامتقارن)
const popular = () => 1 + Math.floor(Math.pow(Math.random(), 3) * N);
const get = (p, name) => http.get(BASE + p, { tags: { name } });

export default function () {
  const r = Math.random();
  let res;
  if (r < 0.25) res = get('/api/home', 'home');
  else if (r < 0.40) res = get('/api/media?kind=audio&limit=24', 'list');
  else if (r < 0.60) { const s = 'seed-' + popular(); res = get('/api/media/' + s, 'media'); get('/api/media/' + s + '/related?limit=16', 'related'); }
  else if (r < 0.75) res = get('/api/search?q=' + encodeURIComponent('اثر ' + rnd(900)) + '&limit=24', 'search');
  else if (r < 0.85) res = get('/api/search?tag=seed-tag-' + rnd(800) + '&limit=24', 'search_tag');
  else if (r < 0.93) res = get('/api/tags?limit=40', 'tags');
  else res = get('/', 'web_home');
  check(res, { 'status 200': (x) => x.status === 200 });
  sleep(Math.random());
}
