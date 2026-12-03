# Project Specification & Execution Roadmap: IS 373 Hosting Server

**Reference Repository:** [kaw393939/373_hosting](https://github.com/kaw393939/373_hosting)
**Target Environment:** Ubuntu 24.04 LTS VPS (Cloud Instance with Public IPv4)
**Companion App (Optional/Chapter 10):** [kaw393939/is373_ci_cd](https://github.com/kaw393939/is373_ci_cd)

---

## 1. Project Overview & Architecture

> [!IMPORTANT]
> **Sprint 1 Focus: Single Domain Server**
> For the first sprint, the scope is focused on establishing a working server hosted on **one single domain** (with Traefik reverse proxy, automatic Let's Encrypt HTTPS, and one Apache container). Subsequent sprints will expand this foundation to multi-domain hosting (5 sites) and companion application delivery.

The objective of this project is to build, configure, deploy, verify, and operate a production-ready web hosting server using **Docker Engine & Docker Compose**, **Traefik v3** (reverse proxy with automated Let's Encrypt TLS certificate generation), and official **Apache HTTP Server (`httpd:2.4-alpine`)** containers.

### High-Level Architecture Diagram

```mermaid
flowchart TD
    Client([Web Client / Browser]) -->|DNS Lookup| DNS[DNS A/AAAA Records]
    Client -->|HTTP :80| Traefik[Traefik v3 Reverse Proxy]
    Client -->|HTTPS :443| Traefik

    subgraph Host ["Ubuntu 24.04 LTS VPS"]
        subgraph DockerBridge ["Docker Bridge Network: hosting-web"]
            Traefik -->|Redirect :80 -> :443| Traefik
            Traefik -->|Host: site1.example.com| Apache1[Apache: Site 1<br/>httpd:2.4-alpine]
            Traefik -->|Host: site2.example.com| Apache2[Apache: Site 2<br/>httpd:2.4-alpine]
            Traefik -->|Host: site3.example.com| Apache3[Apache: Site 3<br/>httpd:2.4-alpine]
            Traefik -->|Host: site4.example.com| Apache4[Apache: Site 4<br/>httpd:2.4-alpine]
            Traefik -->|Host: site5.example.com| Apache5[Apache: Site 5<br/>httpd:2.4-alpine]
            Traefik -->|Host: traefik.example.com/dashboard/| Dash[Internal API & Dashboard]
            Traefik -.->|Host: calc.example.com :8000| Companion[Companion App: Calculator<br/>is373_ci_cd]
        end

        Volumes[Host Bind Mounts]
        Volumes -.->|./sites/site-X:/usr/local/apache2/htdocs:ro| Apache1
        Volumes -.->|./letsencrypt/acme.json:rw 0600| Traefik
    end

    Traefik <-->|ACME HTTP-01 Validation & Renewal| LetsEncrypt([Let's Encrypt Certificate Authority])
```

### Core Architecture Principles
1. **Single Entry Point**: Only the Traefik container publishes host ports (`80` and `443`). No backend Apache or application containers expose host ports directly.
2. **Automated HTTPS & Strict Redirection**: All HTTP (`:80`) requests are permanently redirected to HTTPS (`:443`). TLS certificates are automatically provisioned and renewed via Let's Encrypt using ACME HTTP-01 challenges.
3. **Container Isolation**: Backends communicate strictly over the internal Docker network `hosting-web`.
4. **Persistent & Editable Content**: Apache documents are bind-mounted read-only (`:ro`) from the host filesystem (`./sites/<domain>`), ensuring custom welcome pages survive container restarts and updates.
5. **Decoupled Application Lifecycle**: External applications (such as the calculator app from Chapter 10) integrate via Docker Compose overrides (`compose.override.yaml`) without modifying base hosting configurations.

---

## 2. Checklist: Resources & Inputs NEEDED FROM YOU (User Checklist)

To deploy and verify this live hosting server, you will need to provide or complete the following items:

### A. Infrastructure & Server Access
- [ ] **Ubuntu 24.04 LTS VPS**: Provision a Virtual Private Server (e.g., from DigitalOcean, AWS EC2, Linode/Akamai, Hetzner, Vultr, or GCP).
  - *Architecture:* AMD64 (x86_64) strongly recommended for maximum compatibility with all pre-built images.
  - *IP Address:* Dedicated public IPv4 address (and optionally IPv6).
- [ ] **SSH Access Credentials**:
  - Server Public IP address.
  - SSH User (e.g. `ubuntu` or `root`).
  - SSH Key authentication (or password) allowing root/sudo access.
  *(Alternatively, you can run the generated commands directly in your own terminal session).*
- [ ] **Firewall / Security Group Configuration**:
  - Allow **Inbound Port 22** (SSH).
  - Allow **Inbound Port 80** (HTTP — mandatory for ACME HTTP-01 Let's Encrypt validation and redirects).
  - Allow **Inbound Port 443** (HTTPS — public secure traffic).
  - Ensure all other ports (like 8080, 8091, 8000) remain closed to the public.

### B. Domain Names & DNS Management
- [ ] **Domains / Subdomains**: Access to DNS management for 1 or 2 domains you control (or subdomains).
- [ ] **DNS A Records Configured**: Point the following hostnames to your server's Public IPv4 address:
  - `traefik.<your-domain>` (Dedicated host for Traefik Dashboard).
  - 5 distinct hostnames for the Apache sites (e.g., `<domain>`, `www.<domain>`, `dev.<domain>`, `<domain2>`, `www.<domain2>`, or subdomains like `site1.<domain>`, `site2.<domain>`, etc.).
  - *(Optional for Chapter 10)*: `calc.<your-domain>` for the companion calculator app.
- [ ] **DNS TTL & Propagation**: Ensure DNS records have propagated (verify with `nslookup` or `dig`).

### C. Configuration Inputs
- [ ] **Contact Email Address**: A valid administrative email for Let's Encrypt certificate registration and expiration notices.
- [ ] **Custom Website Content / Preferences**:
  - Any specific text, business branding, or content you want on each of the 5 welcome pages (otherwise clean, distinct modern templates will be generated).
- [ ] **Dashboard Access Strategy**:
  - Standard lab mode (unauthenticated, per textbook demonstration), or
  - Production mode (basic authentication with `htpasswd`).

---

## 3. Checklist: Tasks TO BE COMPLETED BY ME (AI Assistant Checklist)

### Phase 1: Local Stack Configuration & Verification
- [x] **Project Initialization**: Clone `kaw393939/373_hosting` into `scratch/373_hosting`.
- [x] **High-Level Spec Sheet & Roadmap**: Author `PROJECT_SPEC.md` and `implementation_plan.md`.
- [ ] **Configuration Preparation**:
  - Build `hosting.json` containing the validated domains, dashboard hostname, and administrative email.
  - Run `scripts/configure.py` to generate `runtime/compose.yaml`, directory hierarchies, and stub pages.
- [ ] **Custom Welcome Page Generation**:
  - Author 5 distinct, well-styled, semantic HTML5 welcome pages under `runtime/sites/<domain>/index.html` to fulfill lab assessment criteria.
- [ ] **Local Sanity Checks**:
  - Validate generated Docker Compose structure (`docker compose -f runtime/compose.yaml config`).
  - Run offline generator unit tests (`python -m unittest discover -s tests`).

### Phase 2: VPS Server Preparation
- [ ] **Package Management & System Tools**:
  - Update APT metadata (`sudo apt-get update`).
  - Install prerequisites (`git`, `python3`, `curl`, `ca-certificates`).
- [ ] **Docker Engine Installation**:
  - Execute `scripts/install-docker.sh` to install Docker Engine, containerd, and Docker Compose plugin from the official Docker APT repository.
  - Verify Docker installation and architecture (`docker --version`, `docker compose version`, `uname -m`).
- [ ] **Host Firewall Setup**:
  - Configure UFW firewall rules (`ufw allow OpenSSH`, `ufw allow http`, `ufw allow https`, `ufw enable`).

### Phase 3: Deployment & Traefik Provisioning
- [ ] **File Deployment**:
  - Place `runtime/compose.yaml`, `runtime/sites/`, and `runtime/letsencrypt/` onto the VPS.
- [ ] **Secret & Permission Hardening**:
  - Create and secure `runtime/letsencrypt/acme.json` with strict `0600` permissions (`chmod 600`).
- [ ] **Stack Launch**:
  - Deploy containers via `sudo docker compose -f runtime/compose.yaml up -d`.
  - Tail Traefik logs to monitor Let's Encrypt ACME challenges and certificate issuance (`docker compose logs -f traefik`).

### Phase 4: Public Verification & Health Testing
- [ ] **Automated Public Health Checks**:
  - Execute `python3 scripts/verify.py --config hosting.json`.
  - Validate DNS resolution for each hostname.
  - Validate HTTP 301/308 redirects to HTTPS.
  - Validate valid, trusted Let's Encrypt certificates on port 443.
  - Validate distinct HTML content delivered by Apache.
- [ ] **Dashboard Inspection**:
  - Confirm Traefik dashboard operational at `https://<dashboard-host>/dashboard/`.
  - Verify internal routers, services, and middlewares are active.

### Phase 5: Optional Companion Application Delivery (Chapter 10)
- [ ] **Companion App Integration**:
  - Clone `kaw393939/is373_ci_cd` on the VPS.
  - Apply `compose.override.yaml` linking the calculator container to network `hosting-web` with `APP_HOST`.
  - Launch container using `make deploy`.
- [ ] **Automated Release Verification**:
  - Execute `python3 scripts/verify-release.py --url https://<calc-host> --expected-commit <commit-sha>`.
  - Verify live calculator UI and API response.
- [ ] **Rollback Demonstration**:
  - Demonstrate roll back to a prior commit (`make rollback RELEASE=...`) and resume updates (`make resume-updates`).

### Phase 6: Assessment Artifacts & Deliverables Assembly (Chapter 8)
- [ ] **Architecture Diagram**: End-to-end request journey document.
- [ ] **DNS & TLS Verification Logs**: Recorded DNS resolution and SSL certificate inspection outputs.
- [ ] **Dashboard Evidence**: Annotated screenshots or logs of routers, services, and entrypoints.
- [ ] **Controlled Failure Scenario**: Documented failure injection (e.g. misconfigured route or file permissions), hypothesis, log evidence, and corrective action.
- [ ] **Backup & Disaster Recovery Runbook**: Safe backup procedure for `compose.yaml`, site content, and private `acme.json`.

---

## 4. Immediate Next Steps

1. **Set Active Workspace**: Set your active workspace in Antigravity to:
   ```text
   C:\Users\tizzn\.gemini\antigravity\scratch\373_hosting
   ```
2. **Provide Initial Details**:
   - Your domain name(s) and proposed hostnames.
   - Your administrative email address for Let's Encrypt.
   - Whether you already have an active Ubuntu VPS or need guidance launching one.
