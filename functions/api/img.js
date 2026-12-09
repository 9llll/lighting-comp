/**
 * 图片代理（可选）
 * 作用：绕过淘宝/京东/拼多多/抖店的图片防盗链，并让 Cloudflare 边缘缓存图片。
 *
 * 启用方式：
 *   1. 把 public/app.js 顶部的 USE_IMAGE_PROXY 改成 true
 *   2. 本文件保持在仓库根目录的 functions/api/img.js
 *   3. 重新部署即可，无需建 R2 桶、无需绑卡（用 Cache API 缓存）
 */

const ALLOW = [
  'alicdn.com',        // 淘宝 / 天猫
  '360buyimg.com',     // 京东
  'jd.com',            // 京东
  'pddpic.com',        // 拼多多
  'yangkeduo.com',     // 拼多多
  'ecombdimg.com',     // 抖店
  'byteimg.com',       // 字节系图床
  'bytednsdoc.com',    // 字节静态资源
  'bytescm.com'        // 字节 CDN
];

const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function allowed(host) {
  return ALLOW.some((d) => host === d || host.endsWith('.' + d));
}

export async function onRequestGet(context) {
  const { request } = context;
  const raw = new URL(request.url).searchParams.get('u');
  if (!raw) return new Response('missing u', { status: 400 });

  let target;
  try {
    target = new URL(raw);
  } catch (e) {
    return new Response('bad url', { status: 400 });
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return new Response('bad protocol', { status: 400 });
  }
  if (!allowed(target.hostname)) {
    return new Response('host not allowed', { status: 403 });
  }

  // 边缘缓存：同一张图只回源一次
  const cache = caches.default;
  const cacheKey = new Request(request.url, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        Referer: target.origin + '/',
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      },
      cf: { cacheEverything: true }
    });
  } catch (e) {
    return new Response('upstream error', { status: 502 });
  }

  if (!upstream.ok) {
    return new Response('upstream ' + upstream.status, { status: 502 });
  }

  const out = new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('content-type') || 'image/jpeg',
      'Cache-Control': 'public, max-age=604800',
      'Access-Control-Allow-Origin': '*'
    }
  });

  context.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}
