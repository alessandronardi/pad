<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 40 }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 120 120"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
  focusable="false"
>
  <rect width="120" height="120" rx="26" fill="#0A0D12" />
  <rect
    x="4"
    y="4"
    width="112"
    height="112"
    rx="23"
    stroke="#FF5A1F"
    stroke-opacity="0.5"
    stroke-width="2.5"
  />
  <path d="M16 85H78L75.7 92H13.7L16 85Z" fill="#FF5A1F" />
  <path d="M84 85H106L103.7 92H81.7L84 85Z" fill="#34D399" />
  <g transform="translate(4.5 0) translate(60 50) skewX(-18) translate(-60 -50)">
    <path
      fill-rule="evenodd"
      clip-rule="evenodd"
      d="M18 74V26H36C43.5 26 47.5 30.2 47.5 37.5V42.5C47.5 49.8 43.5 54 36 54H27.5V74H18ZM27.5 45.5H35C37.8 45.5 39 44 39 41.5V38.5C39 36 37.8 34.5 35 34.5H27.5V45.5Z"
      fill="#FFFFFF"
    />
    <path
      fill-rule="evenodd"
      clip-rule="evenodd"
      d="M47 74L57 26H66.5L76.5 74H67L65.4 64.5H58.1L56.5 74H47ZM59.4 56H64.1L61.75 39.5L59.4 56Z"
      fill="#FFFFFF"
    />
    <path d="M80.5 74V26H90V65H102V74H80.5Z" fill="#FF5A1F" />
  </g>
</svg>
