import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from './stores/auth';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
    { path: '/invite/:token', name: 'invite', component: () => import('./views/InviteView.vue'), meta: { public: true } },
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
    {
      path: '/food',
      component: () => import('./views/FoodView.vue'),
      children: [
        { path: '', name: 'food', component: () => import('./views/EmptyPane.vue') },
        {
          path: 'products/:id',
          name: 'product',
          component: () => import('./views/ProductView.vue'),
        },
      ],
    },
    { path: '/shopping', name: 'shopping', component: () => import('./views/ShoppingView.vue') },
    {
      path: '/house',
      component: () => import('./views/HouseView.vue'),
      children: [
        { path: '', name: 'house', component: () => import('./views/EmptyPane.vue') },
        {
          path: 'rooms/:roomId',
          name: 'room',
          component: () => import('./views/RoomView.vue'),
        },
        {
          path: 'containers/:id',
          name: 'container',
          component: () => import('./views/ContainerView.vue'),
        },
        {
          path: 'items/:id',
          name: 'item',
          component: () => import('./views/ItemView.vue'),
        },
      ],
    },
    { path: '/map', name: 'map', component: () => import('./views/MapView.vue') },
    { path: '/markets', name: 'markets', component: () => import('./views/MarketsView.vue') },
    {
      path: '/search',
      component: () => import('./views/SearchView.vue'),
      children: [
        { path: '', name: 'search', component: () => import('./views/EmptyPane.vue') },
        {
          path: 'products/:id',
          name: 'search-product',
          component: () => import('./views/ProductView.vue'),
        },
        {
          path: 'catalog/:barcode',
          name: 'search-catalog',
          component: () => import('./views/CatalogPreviewView.vue'),
        },
        {
          path: 'items/:id',
          name: 'search-item',
          component: () => import('./views/ItemView.vue'),
        },
      ],
    },
    { path: '/scan', name: 'scan', component: () => import('./views/ScanView.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
    { path: '/admin', name: 'admin', component: () => import('./views/AdminView.vue') },
    { path: '/labels', name: 'labels', component: () => import('./views/LabelsView.vue') },
    { path: '/s/:code', name: 'publicCode', component: () => import('./views/PublicCodeView.vue') },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (!auth.loaded) await auth.refresh();
  if (to.meta.public) return true;
  if (!auth.user) return { name: 'login', query: { redirect: to.fullPath } };
  if (auth.user.mustChangePassword && to.name !== 'settings') {
    return { name: 'settings', query: { forcePassword: '1' } };
  }
  return true;
});
