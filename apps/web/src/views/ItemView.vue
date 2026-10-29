<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl, resizeImage, uploadMedia } from '../api';

const route = useRoute();
const { t } = useI18n();
const item = ref<any>(null);
const fields = ref<any[]>([]);
const media = ref<any[]>([]);
const nfcOk = typeof window !== 'undefined' && 'NDEFReader' in window;

async function load() {
  item.value = await api(`/items/${route.params.id}`);
  if (!item.value.attributes) item.value.attributes = {};
  fields.value = await api('/fields');
  media.value = await api(`/media?ownerType=item&ownerId=${route.params.id}`);
}
onMounted(load);
watch(() => route.params.id, load);

async function save() {
  await api(`/items/${route.params.id}`, {
    method: 'PATCH',
    json: {
      name: item.value.name,
      notes: item.value.notes,
      tags: item.value.tags,
      attributes: item.value.attributes,
    },
  });
  await load();
}

async function onPhoto(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const blob = await resizeImage(file);
  await uploadMedia('item', String(route.params.id), blob);
  await load();
}

async function setCover(mediaId: string) {
  await api(`/media/item/${route.params.id}/cover`, {
    method: 'POST',
    json: { mediaId },
  });
  await load();
}

async function writeNfc() {
  if (!nfcOk) return alert(t('app.noNfc'));
  const url = `${location.origin}/s/${item.value.publicCode}`;
  // @ts-expect-error Web NFC
  const ndef = new NDEFReader();
  await ndef.write({ records: [{ recordType: 'url', data: url }] });
}
</script>

<template>
  <div v-if="item" class="stack">
    <RouterLink class="handheld-only" :to="`/house/containers/${item.containerId}`">
      ← {{ t('app.back') }}
    </RouterLink>
    <h2 class="page-title">{{ item.name }}</h2>
    <p class="muted">{{ item.publicCode }}</p>
    <form class="card stack" @submit.prevent="save">
      <label>{{ t('app.name') }}<input v-model="item.name" /></label>
      <label>{{ t('app.notes') }}<textarea v-model="item.notes" rows="3" /></label>
      <label
        v-for="f in fields"
        :key="f.id"
      >
        {{ f.label }}
        <input
          v-if="f.type === 'text' || f.type === 'date'"
          v-model="item.attributes[f.key]"
          :type="f.type === 'date' ? 'date' : 'text'"
        />
        <input
          v-else-if="f.type === 'number'"
          v-model.number="item.attributes[f.key]"
          type="number"
        />
        <input
          v-else-if="f.type === 'boolean'"
          v-model="item.attributes[f.key]"
          type="checkbox"
        />
        <select v-else-if="f.type === 'select'" v-model="item.attributes[f.key]">
          <option value="">—</option>
          <option v-for="o in f.options || []" :key="o" :value="o">{{ o }}</option>
        </select>
      </label>
      <button class="primary" type="submit">{{ t('app.save') }}</button>
    </form>

    <section class="card stack">
      <strong>{{ t('app.photos') }}</strong>
      <label>
        {{ t('app.takePhoto') }}
        <input type="file" accept="image/*" capture="environment" @change="onPhoto" />
      </label>
      <div class="row">
        <div v-for="m in media" :key="m.id" class="stack" style="width: 90px">
          <img
            class="thumb"
            style="width: 90px; height: 90px"
            :src="mediaUrl(m.id, 'card')"
            alt=""
          />
          <button type="button" @click="setCover(m.id)">{{ t('app.cover') }}</button>
        </div>
      </div>
    </section>

    <div class="row">
      <button v-if="nfcOk" @click="writeNfc">{{ t('app.nfcWrite') }}</button>
      <RouterLink :to="`/labels?code=${item.publicCode}`">{{ t('app.printLabels') }}</RouterLink>
    </div>
  </div>
</template>
