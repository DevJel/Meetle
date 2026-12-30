import SwiftUI

struct AdminView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss

    enum Tab: String, CaseIterable { case team = "Team", workspaces = "Workspaces", audit = "Audit" }

    @State private var tab: Tab = .team
    @State private var inviteEmail = ""
    @State private var inviteRole: UserRole = .host
    @State private var inviting = false
    @State private var newOrgName = ""
    @State private var creatingOrg = false
    @State private var editingOrgName = ""

    var body: some View {
        VStack(spacing: 0) {
            Picker("Admin", selection: $tab) {
                ForEach(Tab.allCases, id: \.self) { t in
                    Text(t.rawValue).tag(t)
                }
            }
            .pickerStyle(.segmented)
            .padding()

            if let err = store.adminError {
                MeetleErrorBannerView(title: "Admin sync error", message: err) {
                    Task { await store.loadAdminData() }
                }
                .padding(.horizontal)
                .padding(.bottom, 8)
            }

            if store.loadingAdmin && store.teamMembers.isEmpty && store.tenants.isEmpty {
                Spacer()
                MeetleAnimatedLoaderView(message: "Loading admin console…")
                Spacer()
            } else {
                List {
                    switch tab {
                    case .team:
                        if store.activeRole?.canInviteTeam == true {
                            Section("Invite member") {
                                TextField("teammate@company.com", text: $inviteEmail)
                                    .textInputAutocapitalization(.never)
                                    .keyboardType(.emailAddress)
                                Picker("Role", selection: $inviteRole) {
                                    ForEach(UserRole.allCases.filter { store.activeRole?.canAssignSuperAdmin == true || $0 != .superAdmin }) { role in
                                        Text(role.label).tag(role)
                                    }
                                }
                                Button(inviting ? "Sending…" : "Send invite") {
                                    Task {
                                        inviting = true
                                        defer { inviting = false }
                                        do {
                                            let res = try await store.api.inviteMember(email: inviteEmail.trimmingCharacters(in: .whitespaces), role: inviteRole)
                                            store.teamInvites.insert(res.invite, at: 0)
                                            inviteEmail = ""
                                            store.showToast("Invite sent")
                                        } catch {
                                            store.showToast(error.localizedDescription)
                                        }
                                    }
                                }
                                .disabled(inviting || inviteEmail.trimmingCharacters(in: .whitespaces).isEmpty)
                            }
                        }

                        if !store.teamInvites.isEmpty {
                            Section("Pending invites (\(store.teamInvites.count))") {
                                ForEach(store.teamInvites) { invite in
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(invite.email).font(.subheadline.weight(.semibold))
                                            Text(invite.role.label).font(.caption).foregroundStyle(MeetleTheme.muted)
                                        }
                                        Spacer()
                                        if store.activeRole?.canInviteTeam == true {
                                            Button("Revoke", role: .destructive) {
                                                Task { await store.revokeInvite(invite) }
                                            }
                                            .font(.caption.weight(.bold))
                                        }
                                    }
                                }
                            }
                        }

                        Section("Members (\(store.teamMembers.count))") {
                            ForEach(store.teamMembers) { member in
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack(spacing: 12) {
                                        AvatarView(urlString: member.avatarUrl, name: member.name, initials: member.initials, size: 36)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(member.name).font(.subheadline.weight(.bold))
                                            Text(member.email).font(.caption).foregroundStyle(MeetleTheme.muted)
                                        }
                                        Spacer()
                                        Text(member.role.label)
                                            .font(.caption2.weight(.bold))
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 4)
                                            .background(MeetleTheme.accentSoft, in: Capsule())
                                            .foregroundStyle(MeetleTheme.accent)
                                    }
                                    if store.activeRole?.canInviteTeam == true && member.userId != store.authUser?.id {
                                        HStack {
                                            Menu {
                                                ForEach(UserRole.allCases.filter { store.activeRole?.canAssignSuperAdmin == true || $0 != .superAdmin }) { role in
                                                    Button(role.label) {
                                                        Task { await store.updateMemberRole(member: member, role: role) }
                                                    }
                                                }
                                            } label: {
                                                Label("Change role", systemImage: "person.badge.key")
                                                    .font(.caption.weight(.semibold))
                                            }
                                            Spacer()
                                            Button("Remove", role: .destructive) {
                                                Task { await store.removeMember(member) }
                                            }
                                            .font(.caption.weight(.semibold))
                                        }
                                    }
                                }
                                .padding(.vertical, 2)
                            }
                        }

                    case .workspaces:
                        if let current = store.activeTenant, store.activeRole?.canManageSettings == true {
                            Section("Current workspace policy") {
                                TextField("Workspace name", text: $editingOrgName)
                                Button(store.isSaving ? "Saving…" : "Save workspace name") {
                                    let trimmed = editingOrgName.trimmingCharacters(in: .whitespaces)
                                    guard !trimmed.isEmpty else { return }
                                    Task { await store.updateCurrentTenant(name: trimmed) }
                                }
                                .disabled(store.isSaving || editingOrgName.trimmingCharacters(in: .whitespaces).isEmpty)

                                Toggle("Require Email OTP 2FA", isOn: Binding(
                                    get: { current.mfaRequired },
                                    set: { val in Task { await store.updateCurrentTenant(mfaRequired: val) } }
                                ))
                                .tint(MeetleTheme.accent)

                                Toggle("Enforce SSO sign-in", isOn: Binding(
                                    get: { current.ssoEnforced },
                                    set: { val in Task { await store.updateCurrentTenant(ssoEnforced: val) } }
                                ))
                                .tint(MeetleTheme.accent)
                            }
                        }

                        if store.activeRole?.canCreateTenant == true {
                            Section("Create workspace") {
                                TextField("Workspace name", text: $newOrgName)
                                Button(creatingOrg ? "Creating…" : "Create") {
                                    Task {
                                        creatingOrg = true
                                        defer { creatingOrg = false }
                                        do {
                                            let res = try await store.api.createTenant(name: newOrgName.trimmingCharacters(in: .whitespaces), plan: "business")
                                            store.tenants.append(res.tenant)
                                            newOrgName = ""
                                            store.showToast("Workspace created")
                                        } catch {
                                            store.showToast(error.localizedDescription)
                                        }
                                    }
                                }
                                .disabled(creatingOrg || newOrgName.trimmingCharacters(in: .whitespaces).isEmpty)
                            }
                        }
                        Section("Accessible workspaces") {
                            ForEach(store.tenants) { tenant in
                                HStack {
                                    VStack(alignment: .leading) {
                                        Text(tenant.name).font(.subheadline.weight(.bold))
                                        Text("/\(tenant.slug) · \(tenant.plan.uppercased())")
                                            .font(.caption)
                                            .foregroundStyle(MeetleTheme.muted)
                                    }
                                    Spacer()
                                    if tenant.id == store.activeTenant?.id {
                                        Text("Active")
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(MeetleTheme.accent)
                                    } else {
                                        Button("Switch") {
                                            Task { await store.switchTenant(tenant.id) }
                                        }
                                        .font(.caption.weight(.bold))
                                    }
                                }
                            }
                        }

                    case .audit:
                        if store.auditLogs.isEmpty {
                            Text("No audit entries recorded yet.")
                                .foregroundStyle(MeetleTheme.muted)
                        } else {
                            ForEach(store.auditLogs) { entry in
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(entry.action)
                                        .font(.caption.monospaced().weight(.bold))
                                        .foregroundStyle(MeetleTheme.accent)
                                    Text(entry.summary).font(.caption)
                                    Text(entry.actorEmail).font(.caption2).foregroundStyle(MeetleTheme.muted)
                                }
                            }
                        }
                    }
                }
                .refreshable { await store.loadAdminData() }
            }
        }
        .navigationTitle("Admin Console")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    Task { await store.loadAdminData() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .disabled(store.loadingAdmin)
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Done") { dismiss() }
            }
        }
        .task {
            editingOrgName = store.activeTenant?.name ?? ""
            await store.loadAdminData()
        }
    }
}
