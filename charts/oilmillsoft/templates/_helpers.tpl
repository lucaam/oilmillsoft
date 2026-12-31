{{/* Chart helper templates */}}

{{- define "oilmillsoft.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Fully qualified app name: "<release>-<chart>", or just the release name when it
already contains the chart name (e.g. release "oilmillsoft").
*/}}
{{- define "oilmillsoft.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/*
Name of a component's resources: "<fullname>-<component>" (a DNS label).
Usage: include "oilmillsoft.componentName" (list $ "backend")
*/}}
{{- define "oilmillsoft.componentName" -}}
{{- $root := index . 0 -}}
{{- printf "%s-%s" (include "oilmillsoft.fullname" $root | trunc 45 | trimSuffix "-") (index . 1) -}}
{{- end -}}

{{- define "oilmillsoft.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Common labels. */}}
{{- define "oilmillsoft.labels" -}}
helm.sh/chart: {{ include "oilmillsoft.chart" . }}
app.kubernetes.io/name: {{ include "oilmillsoft.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: oilmillsoft
{{- end -}}

{{/*
Selector labels of a component. Deployment selectors are immutable: never change them.
Usage: include "oilmillsoft.selectorLabels" (list $ "backend")
*/}}
{{- define "oilmillsoft.selectorLabels" -}}
{{- $root := index . 0 -}}
app.kubernetes.io/name: {{ include "oilmillsoft.name" $root }}
app.kubernetes.io/instance: {{ $root.Release.Name }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end -}}

{{/* Labels of a component's resources and pods. */}}
{{- define "oilmillsoft.componentLabels" -}}
{{ include "oilmillsoft.labels" (index . 0) }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end -}}

{{- define "oilmillsoft.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "oilmillsoft.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{/*
Image reference "repository:tag[@digest]"; the tag defaults to the chart's appVersion. A tag that
carries its digest ("1.2.3@sha256:...", as the cluster's repository pins them) is used as it is.
With neither tag nor digest, the releaseDigest of the published chart pins its own image.
Usage: include "oilmillsoft.image" (list $ .Values.images.backend)
*/}}
{{- define "oilmillsoft.image" -}}
{{- $root := index . 0 -}}
{{- $image := index . 1 -}}
{{- $tag := $image.tag | default "" | toString -}}
{{- $digest := $image.digest | default "" -}}
{{- if contains "@" $tag -}}
{{- if $digest -}}
{{- fail (printf "the image %s has a digest in its tag and in digest: set only one" $image.repository) -}}
{{- end -}}
{{- printf "%s:%s" $image.repository $tag -}}
{{- else -}}
{{- if not (or $tag $digest) -}}
{{- /* the image of the chart's own release, pinned by the release workflow */ -}}
{{- $digest = $image.releaseDigest | default "" -}}
{{- end -}}
{{- $ref := printf "%s:%s" $image.repository ($tag | default $root.Chart.AppVersion | toString) -}}
{{- if $digest -}}
{{- if not (regexMatch "^sha256:[0-9a-f]{64}$" $digest) -}}
{{- fail (printf "the digest of %s must be sha256:<64 hex digits>" $image.repository) -}}
{{- end -}}
{{- $ref = printf "%s@%s" $ref $digest -}}
{{- end -}}
{{- $ref -}}
{{- end -}}
{{- end -}}

{{/* The host (required). */}}
{{- define "oilmillsoft.host" -}}
{{- $host := required "host is required: the public host name of the installation, e.g. oilmillsoft.example.com" .Values.host -}}
{{- if or (contains "://" $host) (contains "/" $host) -}}
{{- fail "host is a host name, without scheme or path (e.g. oilmillsoft.example.com)" -}}
{{- end -}}
{{- $host -}}
{{- end -}}

{{- define "oilmillsoft.scheme" -}}
{{- ternary "https" "http" .Values.tls -}}
{{- end -}}

{{/* Address of the backend Service, host:port (nginx upstream, devices). */}}
{{- define "oilmillsoft.backendAddress" -}}
{{- printf "%s:%d" (include "oilmillsoft.componentName" (list . "backend")) (.Values.backend.service.port | int) -}}
{{- end -}}

{{/* Name of the application Secret. */}}
{{- define "oilmillsoft.secretName" -}}
{{- .Values.existingSecret | default (include "oilmillsoft.fullname" .) -}}
{{- end -}}

{{/* Name of the database Secret (CNPG: <cluster>-app). */}}
{{- define "oilmillsoft.databaseSecretName" -}}
{{- .Values.database.existingSecret | default (printf "%s-db-app" (include "oilmillsoft.fullname" .)) -}}
{{- end -}}

{{/* "true" when the chart deploys the internal Valkey. */}}
{{- define "oilmillsoft.internalRedis" -}}
{{- if and .Values.redis.enabled (not .Values.redis.url) (not .Values.redis.existingSecret) -}}true{{- end -}}
{{- end -}}

{{/* Secret of the internal Valkey's password (default: the application Secret). */}}
{{- define "oilmillsoft.redisAuthSecretName" -}}
{{- .Values.redis.auth.existingSecret | default (include "oilmillsoft.secretName" .) -}}
{{- end -}}

{{/* The media volume: the claim, or an emptyDir when persistence is off. */}}
{{- define "oilmillsoft.mediaVolume" -}}
- name: media
  {{- if .Values.persistence.media.enabled }}
  persistentVolumeClaim:
    claimName: {{ include "oilmillsoft.mediaClaimName" . }}
  {{- else }}
  emptyDir:
    sizeLimit: 64Mi
  {{- end }}
{{- end -}}

{{/* Name of the media claim. */}}
{{- define "oilmillsoft.mediaClaimName" -}}
{{- .Values.persistence.media.existingClaim | default (include "oilmillsoft.componentName" (list . "media")) -}}
{{- end -}}

{{/*
String form of a value of the `env` map. Helm reads numbers of values files as float64 and
would print 3600000 as "3.6e+06": integral numbers are rendered as integers, other numbers as
they are, booleans as true/false and lists joined with commas.
*/}}
{{- define "oilmillsoft.envString" -}}
{{- $value := . -}}
{{- if kindIs "bool" $value -}}
{{- ternary "true" "false" $value -}}
{{- else if kindIs "float64" $value -}}
{{- if eq $value (floor $value) -}}
{{- $value | int64 | toString -}}
{{- else -}}
{{- $value | toString -}}
{{- end -}}
{{- else if kindIs "slice" $value -}}
{{- $items := list -}}
{{- range $value -}}
{{- $items = append $items (include "oilmillsoft.envString" .) -}}
{{- end -}}
{{- join "," $items -}}
{{- else if kindIs "map" $value -}}
{{- fail "env values must be strings, numbers, booleans or lists" -}}
{{- else if kindIs "invalid" $value -}}
{{- "" -}}
{{- else -}}
{{- $value | toString -}}
{{- end -}}
{{- end -}}

{{/*
The variables the chart sets (value: where to configure them) and the secrets, which never go
into a pod spec in plain text (existingSecret).
*/}}
{{- define "oilmillsoft.managedEnv" -}}
OILMILL_DEBUG: never in a cluster
OILMILL_ENABLE_DEBUG_ENDPOINTS: never in a cluster
OILMILL_DATABASE_URL: database
OILMILL_REDIS_URL: redis
OILMILL_ALLOWED_HOSTS: host and extraHosts
OILMILL_CSRF_TRUSTED_ORIGINS: host and extraHosts
OILMILL_PUBLIC_BASE_URL: host
OILMILL_NUM_PROXIES: numProxies
OILMILL_USE_X_FORWARDED_HOST: set by the chart
OILMILL_SECURE_PROXY_SSL_HEADER: tls
OILMILL_SECURE_COOKIES: tls
OILMILL_OUTBOUND_MESSAGES_ENABLED: outboundMessages
OILMILL_VAPID_SUBJECT: push.vapidSubject or existingSecret
OILMILL_OIDC_ENABLED: oidc.enabled
OILMILL_OIDC_ISSUER: oidc.issuer
OILMILL_OIDC_CLIENT_ID: oidc.clientId or existingSecret
OILMILL_OIDC_CALLBACK_URL: oidc.callbackUrl
OILMILL_OIDC_SCOPES: oidc.scopes
OILMILL_OIDC_GROUPS_CLAIM: oidc.groupsClaim
OILMILL_OIDC_ROLE_MAP: oidc.roleMap
OILMILL_OIDC_DEFAULT_ROLE: oidc.defaultRole
OILMILL_OIDC_ALLOW_LOCAL_LOGIN: oidc.allowLocalLogin
OILMILL_OIDC_AUTO_CREATE_USERS: oidc.autoCreateUsers
OILMILL_OIDC_BACKCHANNEL_URL: development only
OILMILL_SECRET_KEY: existingSecret
OILMILL_SECRET_KEY_FALLBACKS: existingSecret
OILMILL_VAPID_PUBLIC_KEY: existingSecret
OILMILL_VAPID_PRIVATE_KEY: existingSecret
OILMILL_OIDC_CLIENT_SECRET: existingSecret
OILMILL_SCALE_DEVICE_TOKEN: existingSecret
OILMILL_FORKLIFT_DEVICE_TOKEN: existingSecret
OILMILL_TEMPERATURE_DEVICE_TOKEN: existingSecret
OILMILL_PLANT_DEVICE_TOKEN: existingSecret (the plant gateway is deferred, no token is issued)
OILMILL_REDIS_PASSWORD: redis.auth
OILMILL_SUPERUSER_USERNAME: development only (the first superuser comes from the login page)
OILMILL_SUPERUSER_PASSWORD: development only (the first superuser comes from the login page)
OILMILL_ALLOW_SEED_WIPE: development only
{{- end -}}

{{/* The `env` map as EnvVar entries (no leading newline), after the checks. */}}
{{- define "oilmillsoft.userEnv" -}}
{{- $managed := include "oilmillsoft.managedEnv" . | fromYaml -}}
{{- $entries := list -}}
{{- range $key, $value := .Values.env -}}
{{- if hasKey $managed $key -}}
{{- fail (printf "env.%s is not allowed: %s" $key (get $managed $key)) -}}
{{- end -}}
{{- if not (kindIs "invalid" $value) -}}
{{- $entries = append $entries (printf "- name: %s\n  value: %s" $key (include "oilmillsoft.envString" $value | quote)) -}}
{{- end -}}
{{- end -}}
{{- join "\n" $entries -}}
{{- end -}}

{{/* OILMILL_DATABASE_URL (and the variables it is built from) as EnvVar entries. */}}
{{- define "oilmillsoft.databaseEnv" -}}
{{- $secret := include "oilmillsoft.databaseSecretName" . -}}
{{- $db := .Values.database -}}
{{- $query := ternary "" (printf "?%s" ($db.options | trimPrefix "?")) (empty $db.options) -}}
{{- if $db.uriKey }}
- name: OILMILL_DATABASE_URI
  valueFrom:
    secretKeyRef:
      name: {{ $secret }}
      key: {{ $db.uriKey }}
- name: OILMILL_DATABASE_URL
  value: "$(OILMILL_DATABASE_URI){{ $query }}"
{{- else }}
{{- range $name, $key := dict "OILMILL_DB_HOST" $db.hostKey "OILMILL_DB_PORT" $db.portKey "OILMILL_DB_NAME" $db.nameKey "OILMILL_DB_USER" $db.userKey "OILMILL_DB_PASSWORD" $db.passwordKey }}
- name: {{ $name }}
  valueFrom:
    secretKeyRef:
      name: {{ $secret }}
      key: {{ required (printf "database: the key of %s is required when database.uriKey is empty" $name) $key }}
{{- end }}
- name: OILMILL_DATABASE_URL
  value: "postgresql://$(OILMILL_DB_USER):$(OILMILL_DB_PASSWORD)@$(OILMILL_DB_HOST):$(OILMILL_DB_PORT)/$(OILMILL_DB_NAME){{ $query }}"
{{- end }}
{{- end -}}

{{/* OILMILL_REDIS_URL as EnvVar entries. */}}
{{- define "oilmillsoft.redisEnv" -}}
{{- $redis := .Values.redis -}}
{{- if $redis.url }}
- name: OILMILL_REDIS_URL
  value: {{ $redis.url | quote }}
{{- else if $redis.existingSecret }}
- name: OILMILL_REDIS_URL
  valueFrom:
    secretKeyRef:
      name: {{ $redis.existingSecret }}
      key: {{ required "redis.existingSecretKey is required with redis.existingSecret" $redis.existingSecretKey }}
{{- else if $redis.enabled }}
{{- $address := printf "%s:6379/0" (include "oilmillsoft.componentName" (list . "redis")) }}
{{- if $redis.auth.enabled }}
- name: OILMILL_REDIS_PASSWORD
  valueFrom:
    secretKeyRef:
      name: {{ include "oilmillsoft.redisAuthSecretName" . }}
      key: {{ $redis.auth.key }}
- name: OILMILL_REDIS_URL
  value: "redis://:$(OILMILL_REDIS_PASSWORD)@{{ $address }}"
{{- else }}
- name: OILMILL_REDIS_URL
  value: "redis://{{ $address }}"
{{- end }}
{{- else }}
{{- fail "Redis is required: redis.enabled, redis.url or redis.existingSecret" }}
{{- end }}
{{- end -}}

{{/* Allowed host names: the public ones, then the backend Service's (the devices call it). */}}
{{- define "oilmillsoft.allowedHosts" -}}
{{- $backend := include "oilmillsoft.componentName" (list . "backend") -}}
{{- $hosts := concat (list (include "oilmillsoft.host" .)) .Values.extraHosts -}}
{{- $hosts = concat $hosts (list $backend (printf "%s.%s.svc" $backend .Release.Namespace) (printf "%s.%s.svc.cluster.local" $backend .Release.Namespace)) -}}
{{- join "," (uniq $hosts) -}}
{{- end -}}

{{- define "oilmillsoft.trustedOrigins" -}}
{{- $scheme := include "oilmillsoft.scheme" . -}}
{{- $origins := list -}}
{{- range concat (list (include "oilmillsoft.host" .)) .Values.extraHosts -}}
{{- $origins = append $origins (printf "%s://%s" $scheme .) -}}
{{- end -}}
{{- join "," (uniq $origins) -}}
{{- end -}}

{{/*
Environment of every container of the backend image but the scale reader: backend, worker,
beat, migrations.
*/}}
{{- define "oilmillsoft.appEnv" -}}
{{- $scheme := include "oilmillsoft.scheme" . -}}
{{- $host := include "oilmillsoft.host" . -}}
- name: OILMILL_DEBUG
  value: "false"
- name: OILMILL_ENABLE_DEBUG_ENDPOINTS
  value: "false"
- name: OILMILL_ALLOWED_HOSTS
  value: {{ include "oilmillsoft.allowedHosts" . | quote }}
- name: OILMILL_CSRF_TRUSTED_ORIGINS
  value: {{ include "oilmillsoft.trustedOrigins" . | quote }}
- name: OILMILL_PUBLIC_BASE_URL
  value: {{ printf "%s://%s" $scheme $host | quote }}
- name: OILMILL_NUM_PROXIES
  value: {{ .Values.numProxies | int | toString | quote }}
- name: OILMILL_USE_X_FORWARDED_HOST
  value: "true"
- name: OILMILL_SECURE_PROXY_SSL_HEADER
  value: {{ ternary "true" "false" .Values.tls | quote }}
- name: OILMILL_SECURE_COOKIES
  value: {{ ternary "true" "false" .Values.tls | quote }}
- name: OILMILL_OUTBOUND_MESSAGES_ENABLED
  value: {{ ternary "true" "false" .Values.outboundMessages | quote }}
{{- with .Values.push.vapidSubject }}
{{- if not (hasPrefix "mailto:" .) }}
{{- if not (hasPrefix "https://" .) }}
{{- fail "push.vapidSubject is a mailto: address (or an https:// URL)" }}
{{- end }}
{{- end }}
- name: OILMILL_VAPID_SUBJECT
  value: {{ . | quote }}
{{- end }}
- name: OILMILL_OIDC_ENABLED
  value: {{ ternary "true" "false" .Values.oidc.enabled | quote }}
{{- if .Values.oidc.enabled }}
{{- $oidc := .Values.oidc }}
- name: OILMILL_OIDC_ISSUER
  value: {{ required "oidc.issuer is required with oidc.enabled" $oidc.issuer | quote }}
{{- with $oidc.clientId }}
- name: OILMILL_OIDC_CLIENT_ID
  value: {{ . | quote }}
{{- end }}
- name: OILMILL_OIDC_CALLBACK_URL
  value: {{ $oidc.callbackUrl | default (printf "%s://%s/api/v1/auth/oidc/callback/" $scheme $host) | quote }}
- name: OILMILL_OIDC_SCOPES
  value: {{ $oidc.scopes | quote }}
- name: OILMILL_OIDC_GROUPS_CLAIM
  value: {{ $oidc.groupsClaim | quote }}
- name: OILMILL_OIDC_ROLE_MAP
  value: {{ $oidc.roleMap | default dict | toJson | quote }}
{{- if and $oidc.defaultRole (not (has $oidc.defaultRole (list "viewer" "forklift" "tablet" "office"))) }}
{{- fail "oidc.defaultRole is empty (refused) or one of viewer, forklift, tablet, office" }}
{{- end }}
- name: OILMILL_OIDC_DEFAULT_ROLE
  value: {{ $oidc.defaultRole | quote }}
- name: OILMILL_OIDC_ALLOW_LOCAL_LOGIN
  value: {{ ternary "true" "false" $oidc.allowLocalLogin | quote }}
- name: OILMILL_OIDC_AUTO_CREATE_USERS
  value: {{ ternary "true" "false" $oidc.autoCreateUsers | quote }}
{{- end }}
{{- include "oilmillsoft.databaseEnv" . }}
{{- include "oilmillsoft.redisEnv" . }}
{{- with (include "oilmillsoft.userEnv" .) }}
{{ . }}
{{- end }}
{{- with .Values.extraEnv }}
{{ toYaml . }}
{{- end }}
{{- end -}}

{{/* envFrom of the application Secret. */}}
{{- define "oilmillsoft.appEnvFrom" -}}
- secretRef:
    name: {{ include "oilmillsoft.secretName" . }}
{{- end -}}

{{/* Pod security context; the argument: (list $ uid gid). */}}
{{- define "oilmillsoft.podSecurityContext" -}}
{{- $root := index . 0 -}}
runAsNonRoot: true
runAsUser: {{ index . 1 }}
runAsGroup: {{ index . 2 }}
fsGroup: {{ $root.Values.fsGroup | int }}
fsGroupChangePolicy: OnRootMismatch
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{/* Spec lines shared by every pod (service account, pull secrets, priority class). */}}
{{- define "oilmillsoft.podCommon" -}}
serviceAccountName: {{ include "oilmillsoft.serviceAccountName" . }}
automountServiceAccountToken: {{ .Values.serviceAccount.automountServiceAccountToken }}
{{- with .Values.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .Values.priorityClassName }}
priorityClassName: {{ . }}
{{- end }}
{{- end -}}

{{/* The /tmp emptyDir volume. */}}
{{- define "oilmillsoft.tmpVolume" -}}
- name: tmp
  emptyDir:
    {{- with .Values.tmpVolume.medium }}
    medium: {{ . }}
    {{- end }}
    sizeLimit: {{ .Values.tmpVolume.sizeLimit }}
{{- end -}}

{{/* Pod annotations and labels of a component; the argument: (list $ component). */}}
{{- define "oilmillsoft.podMetadata" -}}
{{- $root := index . 0 -}}
labels:
  {{- include "oilmillsoft.componentLabels" . | nindent 2 }}
  {{- with $root.Values.podLabels }}
  {{- toYaml . | nindent 2 }}
  {{- end }}
{{- with $root.Values.podAnnotations }}
annotations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{/* Scheduling fields of a component's values (nodeSelector, tolerations, affinity). */}}
{{- define "oilmillsoft.scheduling" -}}
{{- with .nodeSelector }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .tolerations }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .affinity }}
affinity:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{/* A PersistentVolumeClaim; the argument: (list $ name values). */}}
{{- define "oilmillsoft.pvc" -}}
{{- $root := index . 0 -}}
{{- $values := index . 2 -}}
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: {{ index . 1 }}
  labels:
    {{- include "oilmillsoft.labels" $root | nindent 4 }}
  {{- if $values.keep }}
  annotations:
    helm.sh/resource-policy: keep
  {{- end }}
spec:
  accessModes:
    {{- toYaml $values.accessModes | nindent 4 }}
  {{- with $values.storageClass }}
  storageClassName: {{ . }}
  {{- end }}
  resources:
    requests:
      storage: {{ $values.size }}
{{- end -}}
