<template>
  <div>
    {{ label }}
  </div>
</template>

<script setup lang="ts">
const label: string = 'hi';

// Awaiting a non-thenable: only reported when type information is available.
await 1;
</script>
