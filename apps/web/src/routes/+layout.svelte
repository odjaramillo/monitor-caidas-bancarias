<script lang="ts">
  import '../app.css';
  import favicon from '#lib/assets/favicon.svg';
  import ubuntu from '#lib/assets/fonts/ubuntu-latin.woff2';
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <!-- The one font file of the app. It starts before the CSS asks for it. -->
  <link rel="preload" href={ubuntu} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<a class="skip" href="#main">Saltar al contenido</a>

{@render children()}
