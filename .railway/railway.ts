import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const dataVol = volume("hq-volume", {
    mountPath: "/data",
  });

  const hq = service("hq", {
    source: github("Jaynius/everyday-ai-hq"),
    build: {
      dockerfilePath: "Dockerfile.railway",
    },
    volumeMounts: {
      "/data": dataVol,
    },
    variables: {
      NODE_ENV: "production",
      PORT: "3000",
      OPENCLAW_GATEWAY_TOKEN: preserve(),
      AGENTOS_API_TOKEN: preserve(),
      AGENTOS_INITIAL_ADMIN_PASSWORD: preserve(),
    },
  });

  return project("everyday-ai-hq", {
    resources: [hq],
  });
});