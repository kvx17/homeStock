<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api, mediaUrl, resizeImage, uploadMedia } from '../api';
import { useToast } from '../composables/useToast';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const { toast, showOk, showError } = useToast();
const item = ref<any>(null);
const fields = ref<any[]>([]);
const media = ref<any[]>([]);
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const tagsText = ref('');
const err = ref('');
const nfcOk = typeof window !== 'undefined' && 'NDEFReader' in window;

const applicableFields = computed(() => {
  if (!item.value) return [];
  return fields.value.filter((f) => {
    const mode = f.appliesTo?.mode ?? 'all';
    if (mode === 'all') return true;
    if (mode === 'container') return f.appliesTo?.containerId === item.value.containerId;
    if (mode === 'tag') {
      const tag = f.appliesTo?.tag;
      return tag && Array.isArray(item.value.tags) && item.value.tags.includes(tag);
    }
    return true;
  });
});

function containerLabel(c: any): string {
  const room = rooms.value.find((r) => r.id === c.roomId);
  const byId = new Map(containers.value.map((x) => [x.id, x]));
  const parts: string[] = [];
  if (room) parts.push(room.name);
  for (const aid of c.ancestorIds || []) {
    const a = byId.get(aid);
    if (a) parts.push(a.name);
  }
  parts.push(c.name);
  return parts.join(' / ');
}

async function load() {
  item.value = await api(`/items/${route.params.id}`);
  if (!item.value.attributes) item.value.attributes = {};
  if (!Array.isArray(item.value.tags)) item.value.tags = [];
  tagsText.value = item.value.tags.join(', ');
  fields.value = await api('/fields');
  media.value = await api(`/media?ownerType=item&ownerId=${route.params.id}`);
  containers.value = await api('/containers');
  rooms.value = await api('/rooms');
}
onMounted(load);
watch(() => route.params.id, load);

async function save() {
  err.value = '';
  const tags = tagsText.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  try {
    await api(`/items/${route.params.id}`, {
      method: 'PATCH',
      json: {
        name: item.value.name,
        notes: item.value.notes,
        tags,
        attributes: item.value.attributes,
        containerId: item.value.containerId,
      },
    });
    await load();
    showOk(t('app.saved'));
  } catch (e) {
    const message = e instanceof ApiError ? e.message : String(e);
    err.value = message;
    showError(message);
  }
}

async function remove() {
  if (!window.confirm(t('app.confirmDelete'))) return;
  err.value = '';
  try {
    const containerId = item.value.containerId;
    await api(`/items/${route.params.id}`, { method: 'DELETE' });
    router.replace(containerId ? `/house/containers/${containerId}` : '/house');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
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
  try {
    const url = `${location.origin}/s/${item.value.publicCode}`;
    // @ts-expect-error Web NFC
    const ndef = new NDEFReader();
    await ndef.write({ records: [{ recordType: 'url', data: url }] });
  } catch {
    alert(t('app.noNfc'));
  }
}
</script>

<template>
  <div v-if="item" class="stack">
    <RouterLink class="handheld-only" :to="`/house/containers/${item.containerId}`">
      ← {{ t('app.back') }}
    </RouterLink>
    <h2 class="page-title">{{ item.name }}</h2>
    <p class="muted">{{ item.publicCode }}</p>
    <p v-if="err" class="error-text">{{ err }}</p>
    <form class="card stack" @submit.prevent="save">
      <label>{{ t('app.name') }}<input v-model="item.name" /></label>
      <label>{{ t('app.notes') }}<textarea v-model="item.notes" rows="3" /></label>
      <label>
        {{ t('app.tags') }}
        <input v-model="tagsText" :placeholder="t('app.tagsHint')" />
      </label>
      <label>
        {{ t('app.location') }}
        <select v-model="item.containerId">
          <option v-for="c in containers" :key="c.id" :value="c.id">{{ containerLabel(c) }}</option>
        </select>
      </label>
      <label v-for="f in applicableFields" :key="f.id">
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
        <div v-else-if="f.type === 'multiselect'" class="stack">
          <label
            v-for="o in f.options || []"
            :key="o"
            class="row"
            style="color: inherit"
          >
            <input
              type="checkbox"
              :checked="Array.isArray(item.attributes[f.key]) && item.attributes[f.key].includes(o)"
              @change="
                (() => {
                  const cur = Array.isArray(item.attributes[f.key]) ? [...item.attributes[f.key]] : [];
                  const checked = ($event.target as HTMLInputElement).checked;
                  item.attributes[f.key] = checked
                    ? [...new Set([...cur, o])]
                    : cur.filter((x: string) => x !== o);
                })()
              "
            />
            {{ o }}
          </label>
        </div>
      </label>
      <div class="row">
        <button class="primary" type="submit">{{ t('app.save') }}</button>
        <button class="danger" type="button" @click="remove">{{ t('app.delete') }}</button>
      </div>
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

    <div v-if="toast" class="toast" :class="{ 'is-error': toast.tone === 'error' }">
      <span class="flex-1">{{ toast.message }}</span>
    </div>
  </div>
</template>
