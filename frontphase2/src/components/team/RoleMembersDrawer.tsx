'use client';

import React, { useState, useEffect } from 'react';
import { Search, Users } from 'lucide-react';
import { toast } from 'sonner';
import { getRoles, updateTeamMember, getTeamMembers } from '../../lib/api/teamApi';
import type { SystemRole, Role } from '../../types/team';
import { matchesQuickSearch, buildQuickSearchHaystack } from '../../lib/quickSearch';
import { DrawerFormShell } from '../drawers/DrawerFormShell';
import { DrawerSectionCard, DRAWER_FORM_INPUT, DRAWER_FORM_INPUT_WITH_ICON } from '../drawers/drawerFormUi';

interface RoleMembersDrawerProps {
  isOpen: boolean;
  role: SystemRole;
  onClose: () => void;
  onRoleChange: () => void;
}

// Color mapping for role colors
const roleColorMap: Record<string, string> = {
  purple: 'bg-purple-100 text-purple-700',
  blue: 'bg-blue-100 text-blue-700',
  teal: 'bg-teal-100 text-teal-700',
  green: 'bg-green-100 text-green-700',
  amber: 'bg-amber-100 text-amber-700',
  orange: 'bg-orange-100 text-orange-700',
  red: 'bg-red-100 text-red-700',
  gray: 'bg-gray-100 text-gray-600',
};

const getInitials = (firstName: string, lastName: string) => {
  return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase();
};

export const RoleMembersDrawer: React.FC<RoleMembersDrawerProps> = ({ isOpen, role, onClose, onRoleChange }) => {
  const [members, setMembers] = useState<any[]>([]);
  const [allRoles, setAllRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingMember, setUpdatingMember] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen, role.id]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [rolesRes, membersRes] = await Promise.all([
        getRoles(),
        getTeamMembers({ roleName: role.roleName }),
      ]);

      // Use members from getTeamMembers as it has full data including roleId
      const allMembers = membersRes.data || [];
      
      setMembers(allMembers);
      setAllRoles(rolesRes.data || []);
    } catch (error: any) {
      toast.error(error.message || 'Failed to load role members');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (memberId: string, newRoleId: string) => {
    setUpdatingMember(memberId);
    try {
      await updateTeamMember(memberId, { roleId: newRoleId });
      const member = members.find((u) => u.id === memberId);
      const memberName = member ? `${member.firstName} ${member.lastName}` : 'Member';
      toast.success(`Role updated for ${memberName}`);
      loadData(); // Reload to get updated data
      onRoleChange(); // Notify parent to refresh roles list
    } catch (error: any) {
      toast.error(error.message || 'Failed to update member role');
    } finally {
      setUpdatingMember(null);
    }
  };

  // Filter members by search
  const filteredMembers = members.filter((member) => {
    if (!searchQuery) return true;
    return matchesQuickSearch(
      buildQuickSearchHaystack(member.firstName, member.lastName, member.designation),
      searchQuery,
    );
  });

  return (
    <DrawerFormShell
      isOpen={isOpen}
      onClose={onClose}
      title="Role Members"
      subtitle={role.roleName}
      headerIcon={Users}
      guardUnsaved={false}
      zBackdrop={200}
      zPanel={210}
    >
      <DrawerSectionCard
        title="Assigned members"
        subtitle="Search and move members to another role"
        icon={Users}
        accent="blue"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search members..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={DRAWER_FORM_INPUT_WITH_ICON}
            />
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="size-8 animate-spin rounded-full border-4 border-blue-600/30 border-t-blue-600" />
            </div>
          ) : members.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center">
              <p className="text-sm text-slate-500">No members assigned to this role yet.</p>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500">
                {filteredMembers.length} member{filteredMembers.length !== 1 ? 's' : ''} with this role
              </p>
              <div className="space-y-2">
                {filteredMembers.map((member) => {
                  const currentRoleId = member.role?.id || role.id;

                  return (
                    <div
                      key={member.id}
                      className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center"
                    >
                      <div className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${roleColorMap[(role.color ?? '').toLowerCase()] || 'bg-gray-100 text-gray-600'}`}>
                        {getInitials(member.firstName, member.lastName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-slate-900">
                          {member.firstName} {member.lastName}
                        </div>
                        {member.designation ? (
                          <div className="text-xs text-slate-500">{member.designation}</div>
                        ) : null}
                      </div>
                      <span
                        className={`self-start rounded-full px-2 py-0.5 text-xs font-medium sm:self-center ${
                          member.status === 'ACTIVE'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {member.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                      </span>
                      <div className="w-full sm:w-52">
                        <select
                          value={currentRoleId}
                          onChange={(e) => handleRoleChange(member.id, e.target.value)}
                          disabled={updatingMember === member.id}
                          className={`${DRAWER_FORM_INPUT} disabled:cursor-not-allowed disabled:opacity-50`}
                        >
                          {allRoles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.roleName}
                            </option>
                          ))}
                        </select>
                        {updatingMember === member.id ? (
                          <div className="mt-1 text-xs text-slate-500">Updating...</div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </DrawerSectionCard>
    </DrawerFormShell>
  );
};
