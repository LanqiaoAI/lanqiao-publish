<script setup lang="ts">
defineProps<{ name: string; cls?: string }>()
</script>

<template>
  <svg class="ic" :class="cls" aria-hidden="true">
    <use :href="`#i-${name}`" />
  </svg>
</template>
