<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { audible, toggleMute } from '../audio/sound';
import PixelIcon from './PixelIcon.vue';

/** Mutes the sound or turns it back on; the volume itself is set in the pause menu. */
const { t } = useI18n();
const label = computed(() => t(audible.value ? 'sound.mute' : 'sound.unmute'));
</script>

<template>
  <button
    type="button"
    class="blocky-button icon-button"
    :data-tip="label"
    :aria-label="label"
    @click="toggleMute"
  >
    <PixelIcon :name="audible ? 'sound' : 'muted'" />
  </button>
</template>
