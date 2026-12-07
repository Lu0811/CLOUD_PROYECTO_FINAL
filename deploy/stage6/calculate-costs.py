"""Budget scenario, us-east-1 list prices verified 2026-12-06; no credits deducted."""
import json
hours = 730
additional = {
    'fargate_2_tasks_025vcpu_05gib': 2 * hours * (.25 * .03238 + .5 * .00356),
    'alb_hours': hours * .0225,
    'ipv4_2_tasks_internal_alb': 2 * hours * .005,
    'cloudfront_budget_before_free_allowances': 10 * .085 + 100000 / 10000 * .01 + .02,
    'target_tracking_alarm_budget': 4 * .10,
    'ecr_2gb': 2 * .10,
    'new_registry_secret': .40,
    'logs_2gb_ingest_1gb_storage': 2 * .50 + .03,
}
existing = {
    'ec2_t4g_small': hours * .0168,
    'ec2_ebs_20gb_gp3': 20 * .08,
    'rds_t4g_micro': hours * .016,
    'rds_20gb_gp3': 20 * .115,
    'ipv4_ec2_and_rds': 2 * hours * .005,
    'existing_secrets_endpoint_1az': hours * .01,
    '3_application_secrets_plus_rds_managed': 4 * .40,
    'variable_stage5_budget_allowance': 5,
}
low = sum(additional.values()) + hours * .008 * .1
high = sum(additional.values()) + hours * .008
print(json.dumps({'hours': hours, 'additional': additional, 'existing_budget': existing,
    'additional_low_01lcu': round(low, 2), 'additional_high_1lcu': round(high, 2),
    'total_low': round(low + sum(existing.values()), 2),
    'total_high': round(high + sum(existing.values()), 2),
    'additional_when_both_services_at_2_tasks_1lcu': round(high + additional['fargate_2_tasks_025vcpu_05gib'] + 2 * hours * .005, 2)}, indent=2))
