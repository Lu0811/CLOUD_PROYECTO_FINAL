variable "fog_queue_visibility_seconds" {
  type    = number
  default = 180
  validation {
    condition     = var.fog_queue_visibility_seconds >= 180 && var.fog_queue_visibility_seconds <= 43200
    error_message = "Visibility must be between 180 and 43200 seconds."
  }
}
variable "fog_api_burst" {
  type    = number
  default = 10
  validation {
    condition     = var.fog_api_burst >= 1 && floor(var.fog_api_burst) == var.fog_api_burst
    error_message = "Burst must be a positive integer."
  }
}
variable "fog_api_rate" {
  type    = number
  default = 5
  validation {
    condition     = var.fog_api_rate > 0
    error_message = "Rate must be positive."
  }
}

variable "fog_ingestion_enabled" {
  type        = bool
  default     = false
  description = "Keep queue ingestion disabled until database, secrets and consumer readiness are confirmed."
}

# Physical activation is separate from the validated synthetic pipeline.
variable "fog_physical_processing_enabled" {
  type        = bool
  default     = false
  description = "Enable physical-receipt-v1 only after authorized validation. Does not calculate attendance."
}
variable "fog_physical_ingestion_enabled" {
  type        = bool
  default     = false
  description = "Enable physical ingress only after the consumer has been deployed and validated."
  validation {
    condition     = !var.fog_physical_ingestion_enabled || (var.fog_physical_processing_enabled && var.fog_consumer_enabled && var.fog_ingestion_enabled)
    error_message = "Physical ingress requires enabled physical processing, consumer mapping and ingestion."
  }
}

variable "fog_registry_revision" {
  type = string
  default = ""
  description = "Non-secret registry revision for in-place backend secret refresh."
}
