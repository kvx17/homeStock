<script setup lang="ts">
import { onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';

const route = useRoute();
const router = useRouter();

onMounted(async () => {
  const data = await api<any>(`/s/${route.params.code}`);
  if (data.type === 'container') {
    await router.replace(`/house/containers/${data.doc.id}`);
  } else if (data.type === 'item') {
    await router.replace(`/house/items/${data.doc.id}`);
  } else {
    await router.replace('/');
  }
});
</script>

<template>
  <p class="muted">…</p>
</template>
