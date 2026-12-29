locals {
  # Workspaces are "production" and "pr-<n>" (selected by the deploy workflow).
  is_production = terraform.workspace == "production"

  # MetalLB address (pool 192.168.178.230-250, assigned explicitly only).
  load_balancer_ip = "192.168.178.234"
}

# Namespace
resource "kubernetes_namespace" "app" {
  metadata {
    name = "${var.application_name}-${terraform.workspace}"
  }
}

# ConfigMap
resource "kubernetes_config_map" "app" {
  depends_on = [kubernetes_namespace.app]

  metadata {
    name      = "${var.application_name}-config"
    namespace = kubernetes_namespace.app.metadata[0].name
  }

  data = var.config
}

# Secret
resource "kubernetes_secret" "app" {
  depends_on = [kubernetes_namespace.app]

  metadata {
    name      = "${var.application_name}-secret"
    namespace = kubernetes_namespace.app.metadata[0].name
  }

  data = merge(var.secrets, { DATABASE_URL = local.database_url })

  lifecycle {
    precondition {
      condition     = local.database_url != ""
      error_message = "Set DEPLOYMENT_DATABASE_URL as a secret of the GitHub environment production."
    }
  }
}

# Deployment
resource "kubernetes_deployment" "app" {
  depends_on = [
    kubernetes_namespace.app,
    kubernetes_config_map.app,
    kubernetes_secret.app,
    kubernetes_deployment.preview_database,
    kubernetes_service.preview_database,
    kubernetes_persistent_volume_claim.sqlite_db,
  ]

  metadata {
    name      = "${var.application_name}-deployment"
    namespace = kubernetes_namespace.app.metadata[0].name
  }

  timeouts {
    create = "1m"
    update = "1m"
    delete = "1m"
  }

  spec {
    replicas = var.replicas

    # The old version must be gone before its SQLite data is copied, or what it
    # writes after that is lost.
    strategy {
      type = "Recreate"
    }

    selector {
      match_labels = {
        app = "${var.application_name}-deployment"
      }
    }

    template {
      metadata {
        labels = {
          app = "${var.application_name}-deployment"
        }

        # Force a rolling restart of the pod when secrets or config change.
        # Updating only a Secret/ConfigMap value doesn't alter the pod spec, so
        # the Deployment won't roll out and the pod keeps running with the old
        # env. Hashing the values into a template annotation changes the pod
        # template whenever they do, which forces a restart.
        # (timestamp() can't be used here: it differs between plan and apply,
        # which makes the kubernetes provider error with an inconsistent plan.)
        annotations = {
          "deployment/secrets-hash" = sha1(jsonencode(var.secrets))
          "deployment/config-hash"  = sha1(jsonencode(var.config))
        }
      }

      spec {
        automount_service_account_token = false

        init_container {
          name  = "${var.application_name}-migrate-db"
          image = var.image
          command = [
            "sh",
            "-c",
            "cd /app && bun db:migrate && bun scripts/import-sqlite.ts"
          ]

          env_from {
            secret_ref {
              name = kubernetes_secret.app.metadata[0].name
            }
          }

          dynamic "env" {
            for_each = kubernetes_persistent_volume_claim.sqlite_db

            content {
              name  = "SQLITE_IMPORT_PATH"
              value = "/sqlite/db.sqlite"
            }
          }

          dynamic "volume_mount" {
            for_each = kubernetes_persistent_volume_claim.sqlite_db

            content {
              name       = "sqlite-data"
              mount_path = "/sqlite"
              read_only  = true
            }
          }
        }


        container {
          name  = var.application_name
          image = var.image

          resources {
            limits = {
              cpu    = "1000m" # 1 CPU core
              memory = "512Mi" # 1GB memory
            }
            requests = {
              cpu    = "250m"  # 0.25 CPU core
              memory = "256Mi" # 512MB memory
            }
          }

          port {
            container_port = var.application_port
          }

          readiness_probe {
            http_get {
              path = "/api/health"
              port = var.application_port
            }
            period_seconds = 10
          }

          env_from {
            config_map_ref {
              name = kubernetes_config_map.app.metadata[0].name
            }
          }

          env_from {
            secret_ref {
              name = kubernetes_secret.app.metadata[0].name
            }
          }
        }

        dynamic "volume" {
          for_each = kubernetes_persistent_volume_claim.sqlite_db

          content {
            name = "sqlite-data"

            persistent_volume_claim {
              claim_name = volume.value.metadata[0].name
            }
          }
        }
      }
    }
  }
}

# Service
resource "kubernetes_service" "app" {
  depends_on = [kubernetes_namespace.app]

  metadata {
    name      = "${var.application_name}-service"
    namespace = kubernetes_namespace.app.metadata[0].name
  }

  spec {
    # Production gets its own LAN address, which the homelab Caddy proxies
    # finance.homelab.rutgerpronk.com to. Never an ingress: the app has no
    # authentication and Traefik also serves the public sites.
    load_balancer_ip = local.is_production ? local.load_balancer_ip : null

    selector = {
      app = kubernetes_deployment.app.metadata[0].name
    }

    port {
      port        = 80
      target_port = var.application_port
      protocol    = "TCP"
    }

    type = local.is_production ? "LoadBalancer" : "ClusterIP"
  }
}
