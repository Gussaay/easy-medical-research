export function companionStatus(entitlement, request, device, staff=false) {
  if(staff) return 'approved';
  if(entitlement?.deviceHash && entitlement.deviceHash===device && entitlement.active===true) return 'approved';
  if(request?.state==='pending'&&request.deviceHash===device) return 'pending';
  if(entitlement?.active===true) return 'other-device';
  if(request?.state==='rejected'&&request.deviceHash===device) return 'rejected';
  return 'unverified';
}
