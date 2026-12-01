import { useEffect, useState } from 'react';
import { parseRoute, type Route } from './router.js';

/**
 * 订阅 hash 变化。
 *
 * 用 useEffect + useState 而不是外部 store：路由是全局唯一值，
 * 但读取它的组件都在同一棵树下，React 的批处理足够。
 */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onChange);
    // 首次挂载时补一次：有些浏览器在刷新后不会派发 hashchange
    onChange();
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return route;
}
