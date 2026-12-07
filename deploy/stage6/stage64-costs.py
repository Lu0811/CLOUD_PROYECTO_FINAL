"""Same verified us-east-1 list prices as Stage 6.3; 730 h; no credit deduction."""
import json
hours=730
fixed={
 'fargate_two_minimum_tasks':2*hours*(.25*.03238+.5*.00356),
 'internal_alb_base':hours*.0225,
 'rds_t4g_micro':hours*.016,
 'rds_gp3_20gb':20*.115,
 'public_ipv4_two_tasks_and_rds':3*hours*.005,
 'existing_secrets_endpoint_one_az':hours*.01,
 'five_secrets_including_rds_managed':5*.40,
 'sixteen_standard_alarms_budget':16*.10,
}
variable={'ecr_2gb':.2,'logs_budget':1.03,'cloudfront_before_allowances':.97,'other_stage5_requests_metrics_s3_budget':3.8}
removed={'ec2_t4g_small':hours*.0168,'ec2_gp3_20gb':20*.08,'ec2_elastic_ipv4':hours*.005}
low=sum(fixed.values())+sum(variable.values())+hours*.008*.1
high=sum(fixed.values())+sum(variable.values())+hours*.008
print(json.dumps({'currency':'USD','hours':hours,'without_ec2_fixed':fixed,'variable_scenario':variable,'alb_lcu_01_to_1':{'low':hours*.008*.1,'high':hours*.008},'without_ec2_total':{'low':round(low,2),'high':round(high,2)},'removed_by_full_retirement':removed,'full_retirement_monthly_saving':round(sum(removed.values()),2),'reversible_stop_monthly_saving_compute_only':round(removed['ec2_t4g_small'],2),'fixed_monthly_total':round(sum(fixed.values()),2),'stopped_ec2_total':{'low':round(low+removed['ec2_gp3_20gb']+removed['ec2_elastic_ipv4'],2),'high':round(high+removed['ec2_gp3_20gb']+removed['ec2_elastic_ipv4'],2)},'assumptions':['Two Fargate tasks at minimum; scaling/deployment overlap adds variable costs.','RDS, VPC, Fog/Serverless and existing Secrets Manager endpoint retained.','Private S3 release bucket retained for rollback; storage/requests included in variable budget.','No new domain, NAT or paid endpoint; ALB internal has no billed public IPv4.','CloudFront allowances, credits, taxes and unpredictable transfer excluded from net billing estimate.','No EC2 retirement or stop applied.']},indent=2))
