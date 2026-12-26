#!/usr/bin/env python3
"""One isolated release-pinned Solar ABI build; fail closed before SDK generation."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import platform
import subprocess
import tarfile
import tomllib
import urllib.request
import zipfile

REVISION = '8e014d827e170a7b45897621158ce8e1c8fdd46f'
SOLAR_COMMIT = 'e7a91fc70f29dc8d0c236d56a2aa7706dc2555cf'
COMPILER_VERSION = '0.8.38+commit.e7a91fc7.solar.0.3.0'
# forgeds, the Diesis Foundry fork, published as commit-named release archives.
FORGEDS_COMMIT = '4ca15fcba25aa61a1b436d28b428e30b459f3d56'
FORGEDS_VERSION = 'forgeds Version: 1.9.1-dev'
FORGEDS_RELEASE = 'https://github.com/doublesharp/foundry/releases/download/forgeds/'
FORGEDS_DIGESTS = {
    'darwin_arm64': '39c4b0fd5ab8cd7ee2b411a1e0a5ac8519a5566bdd25d50f90ae9bd47ab01f63',
    'linux_amd64': 'a1341d56a7fc743b4d87853596baaf0931a6e4348106def1a6994bc793c5b62f',
}
GENERATOR_COMMIT = '152e26da00f5f850deb5ff66e36c9de70a9f2b2b'
SRI = 'sha512-WJlSkF3gVdOua6zyN9uJEFBxY37cwe6YXU0Au/+t5wC6poK5i/ZV3w1oTgwyf0M+C2DEBbUyOIDsEU827+GOQQ=='


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def download(url, destination):
    require(url.startswith('https://'), 'HTTPS required')
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent':'diesis-sdk-provenance'}), timeout=120) as response:
        data = response.read()
    destination.write_bytes(data)
    return data


def json_download(url, destination):
    return json.loads(download(url, destination))


def safe_name(name):
    path = PurePosixPath(name)
    require(name and not path.is_absolute() and '..' not in path.parts and '\\' not in name, 'archive path escape')
    return path


def extract_zip(data, destination):
    files = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        seen = set()
        for info in archive.infolist():
            safe_name(info.filename)
            require(info.filename not in seen, 'duplicate ZIP member')
            seen.add(info.filename)
            require((info.external_attr >> 16) & 0o170000 != 0o120000, 'ZIP symlink')
            if info.is_dir():
                continue
            content = archive.read(info)
            path = destination / info.filename
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
            files.append({'path':info.filename, 'sha256':sha(content)})
    return files


def tar_files(data):
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        for info in archive:
            safe_name(info.name)
            require(info.isdir() or info.isfile(), 'nonregular TAR member')
            if info.isfile():
                require(info.name not in files, 'duplicate TAR member')
                files[info.name] = archive.extractfile(info).read()
    return files


def executable(path, data):
    path.write_bytes(data)
    path.chmod(0o700)
    return path


def run(args, cwd=None, env=None, stdout_only=False):
    return subprocess.check_output([str(x) for x in args], cwd=cwd, env=env, stderr=None if stdout_only else subprocess.STDOUT).decode()



def validate_signature_provenance(report):
    """Bind an npm-verified DSSE statement; this function does not verify signatures."""
    require(isinstance(report, dict) and not report.get('invalid') and not report.get('missing'), 'npm audit errors')
    packages = [item for item in report.get('verified', []) if item.get('name') == '@0xdoublesharp/abi-typegen' and item.get('version') == '0.10.0']
    require(len(packages) == 1, 'exact verified package required')
    bundles = [item for item in packages[0].get('attestationBundles', []) if item.get('predicateType') == 'https://slsa.dev/provenance/v1']
    require(len(bundles) == 1, 'unique verified SLSA statement required')
    envelope = bundles[0]['bundle']['dsseEnvelope']
    require(envelope.get('payloadType') == 'application/vnd.in-toto+json', 'wrong DSSE payload type')
    payload = envelope['payload']
    require(isinstance(payload, str) and len(payload) < 2000000, 'invalid DSSE payload')
    statement = json.loads(base64.b64decode(payload, validate=True))
    require(statement.get('_type') == 'https://in-toto.io/Statement/v1' and statement.get('predicateType') == 'https://slsa.dev/provenance/v1', 'wrong SLSA statement')
    expected_digest = base64.b64decode(SRI.split('-', 1)[1], validate=True).hex()
    require(statement.get('subject') == [{'name':'pkg:npm/%400xdoublesharp/abi-typegen@0.10.0', 'digest':{'sha512':expected_digest}}], 'SLSA subject differs from pinned package integrity')
    definition = statement['predicate']['buildDefinition']
    require(definition.get('buildType') == 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1', 'wrong release build type')
    require(definition.get('externalParameters', {}).get('workflow') == {'ref':'refs/tags/v0.10.0', 'repository':'https://github.com/0xdoublesharp/abi-typegen', 'path':'.github/workflows/release.yml'}, 'wrong release workflow')
    require(definition.get('resolvedDependencies') == [{'uri':'git+https://github.com/0xdoublesharp/abi-typegen@refs/tags/v0.10.0', 'digest':{'gitCommit':GENERATOR_COMMIT}}], 'wrong release source commit')

def source_build_command(forge, common):
    return [forge, 'build', 'src', *common, '--skip', 'test', '--skip', 'script']


def validate_compiler_version(version):
    require('solar 0.3.0+commit.e7a91fc7' in version.splitlines(), 'Solar release version')
    require('Solc-Compatible Version: ' + COMPILER_VERSION in version.splitlines(), 'compiler long version')
    require('Commit SHA: ' + SOLAR_COMMIT in version.splitlines(), 'Solar source commit')


def forgeds_asset(platform_name):
    require(platform_name in FORGEDS_DIGESTS, 'no pinned forgeds archive for platform')
    return f'forgeds-{FORGEDS_COMMIT[:7]}_{platform_name}.tar.gz', FORGEDS_DIGESTS[platform_name]


def verify_forgeds_archive(data, published, pinned):
    # The release-published checksum and the reviewed pin must both match the bytes.
    fields = published.split()
    require(len(fields) == 2 and fields[0] == pinned, 'published forgeds checksum differs from pin')
    require(sha(data) == pinned, 'forgeds archive checksum')


def validate_forgeds_version(version):
    lines = version.splitlines()
    require(FORGEDS_VERSION in lines, 'forgeds release version')
    require('Commit SHA: ' + FORGEDS_COMMIT in lines, 'forgeds source commit')


def forgeds_environment(base, work, extra):
    # A fresh HOME keeps forgeds' shared compiler-output cache (~/.foundry/cache)
    # from serving results that bypass the capture wrapper.
    home = work / 'forgeds-home'
    home.mkdir()
    return dict(base, HOME=str(home), **extra)


def platform_assets():
    supported = {
        ('Linux', 'x86_64'): ('linux_amd64', 'x86_64-unknown-linux-gnu', '15a613746dd30ca772664824d97feddb5c5163ec2380aa556a2d270eacedc5fc'),
        ('Darwin', 'arm64'): ('darwin_arm64', 'aarch64-apple-darwin', '6d213a61324b77d55868795b516661c84ec77b41c60befddb4f0cb7a0168d0b1'),
    }
    identity = (platform.system(), platform.machine())
    require(identity in supported, 'qualified platforms are Linux x86_64 and Darwin arm64 only')
    return supported[identity]


def qualify(checkout, work):
    forge_target, native_target, solar_digest = platform_assets()
    verifier = Path(__file__).with_name('verify-contract-artifacts.py')
    require(verifier.is_file() and not verifier.is_symlink(), 'reviewed verifier missing before build')
    wrapper = Path(__file__).with_name('solc-capture.py')
    require(wrapper.is_file() and not wrapper.is_symlink() and os.access(wrapper, os.X_OK), 'capture wrapper missing before build')
    checkout = checkout.resolve(strict=True)
    require(run(['git',f'--work-tree={checkout}','-C',checkout,'rev-parse','HEAD']).strip() == REVISION, 'wrong contracts HEAD')
    require(not run(['git',f'--work-tree={checkout}','-C',checkout,'status','--porcelain']).strip(), 'dirty contracts checkout')
    require(not any(k.startswith('FOUNDRY_') for k in os.environ), 'ambient FOUNDRY configuration')
    require(not (Path.home()/'.foundry/foundry.toml').exists(), 'global Foundry config')
    require(not work.exists(), 'work directory must be fresh')
    work.mkdir(parents=True)
    dependencies = []
    for item in tomllib.loads((checkout/'soldeer.lock').read_text())['dependencies']:
        archive = work / (item['name'].replace('@','') + '.zip')
        data = download(item['url'], archive)
        require(sha(data) == item['checksum'], 'locked dependency checksum')
        root = checkout/'dependencies'/f"{item['name']}-{item['version']}"
        require(not root.exists(), 'dependency directory must be fresh')
        files = extract_zip(data, root)
        dependencies.append({'name':item['name'],'version':item['version'],'archivePath':str(archive),'archiveSha256':sha(data),'lockIntegrity':item['integrity'],'url':item['url'],'root':str(root),'files':files})
    dep_manifest=work/'dependencies.json';dep_manifest.write_text(json.dumps(dependencies))
    forgeds_archive,forgeds_digest=forgeds_asset(forge_target)
    published=download(FORGEDS_RELEASE+forgeds_archive+'.sha256',work/(forgeds_archive+'.sha256')).decode()
    data=download(FORGEDS_RELEASE+forgeds_archive,work/forgeds_archive)
    verify_forgeds_archive(data,published,forgeds_digest)
    members=[content for name,content in tar_files(data).items() if PurePosixPath(name).name=='forgeds']
    require(len(members)==1,'unique forgeds executable required')
    forge=executable(work/'forgeds',members[0])
    forgeds_env=forgeds_environment(os.environ,work,{})
    forge_version=run([forge,'--version'],env=forgeds_env);validate_forgeds_version(forge_version)
    solar_archive = f'solar-{native_target}.tar.gz'
    data = download('https://github.com/paradigmxyz/solar/releases/download/v0.3.0/' + solar_archive, work / solar_archive)
    require(sha(data) == solar_digest, 'Solar archive checksum')
    binaries = [content for name, content in tar_files(data).items() if PurePosixPath(name).name == 'solar']
    require(len(binaries) == 1, 'unique Solar executable required')
    solc = executable(work / 'solar', binaries[0])
    validate_compiler_version(run([solc, '--version']))
    registry=json_download('https://registry.npmjs.org/@0xdoublesharp/abi-typegen/0.10.0',work/'typegen-registry.json')
    require(registry['gitHead']==GENERATOR_COMMIT and registry['dist']['integrity']==SRI,'published generator identity')
    # npm's official audit verifies registry signatures and published provenance.
    # Isolated install is script-free; it does not execute the download shim.
    npm_audit=work/'npm-provenance';npm_audit.mkdir()
    (npm_audit/'package.json').write_text(json.dumps({'private':True,'packageManager':json.loads((Path(__file__).parents[1]/'package.json').read_text())['packageManager'],'dependencies':{'@0xdoublesharp/abi-typegen':'0.10.0'}}))
    run(['pnpm','install','--ignore-scripts','--registry=https://registry.npmjs.org'],cwd=npm_audit)
    audit_text = run(['npm', 'audit', 'signatures', '--json', '--include-attestations', '--registry=https://registry.npmjs.org'], cwd=npm_audit, stdout_only=True)
    audit = json.loads(audit_text)
    validate_signature_provenance(audit)
    (work / 'npm-signature-verification.json').write_text(audit_text)
    data=download(registry['dist']['tarball'],work/'typegen-npm.tgz')
    require('sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()==SRI,'npm SRI mismatch')
    npm=tar_files(data);checksums=json.loads(npm['package/checksums.json'])
    archive_name=f'abi-typegen-{native_target}.tar.gz'
    data=download('https://github.com/0xdoublesharp/abi-typegen/releases/download/v0.10.0/'+archive_name,work/'typegen-platform.tgz')
    require(sha(data)==checksums['files'][archive_name],'generator platform checksum')
    typegen=executable(work/'abi-typegen',tar_files(data)['abi-typegen'])
    require(run([typegen,'--version']).strip()=='abi-typegen 0.10.0','generator actual version')
    outputs={k:str(work/k) for k in ('out','cache','captures','build-info')}
    for directory in outputs.values():Path(directory).mkdir()
    wrapper=Path(__file__).with_name('solc-capture.py').resolve()
    env=dict(forgeds_env,DIESIS_SDK_REAL_SOLC=str(solc),DIESIS_SDK_SOLC_CAPTURE_DIR=outputs['captures'])
    common=['--root',str(checkout),'--offline','--use',str(wrapper),'--evm-version','osaka','--via-ir','--optimize','--optimizer-runs','200','--out',outputs['out'],'--cache-path',outputs['cache'],'--build-info','--build-info-path',outputs['build-info']]
    config=json.loads(run([forge,'config','--json',*common],cwd=checkout,env=env))
    require(config['solc']==str(wrapper) and config['optimizer'] and config['optimizer_runs']==200 and config['via_ir'] and config['evm_version']=='osaka' and config['build_info'] and config['out']==outputs['out'] and config['cache_path']==outputs['cache'],'resolved compiler config mismatch')
    (work/'forge-config.json').write_text(json.dumps(config))
    command=source_build_command(forge, common)
    (work/'build-argv.json').write_text(json.dumps([str(x) for x in command]))
    with (work/'build.log').open('wb') as log:
        result=subprocess.run([str(x) for x in command],cwd=checkout,env=env,stdout=log,stderr=subprocess.STDOUT)
    require(result.returncode==0,'sole forgeds build failed; no automatic retry permitted')
    proof = {
        'checkout': str(checkout),
        'contractsRevision': REVISION,
        'dependencyManifest': str(dep_manifest),
        'solc': {
            'path': str(solc),
            'sha256': sha(solc.read_bytes()),
            'longVersion': COMPILER_VERSION,
            'sourceCommit': SOLAR_COMMIT,
            'archiveSha256': solar_digest,
        },
        'generator': {
            'path': str(typegen),
            'binarySha256': sha(typegen.read_bytes()),
            'version': 'abi-typegen 0.10.0',
            'sourceCommit': GENERATOR_COMMIT,
            'target': native_target,
            'packageIntegrity': SRI,
            'archivePath': str(work / 'typegen-platform.tgz'),
            'archiveSha256': checksums['files'][archive_name],
        },
        'forge': {
            'path': str(forge),
            'sha256': sha(forge.read_bytes()),
            'version': forge_version,
            'sourceCommit': FORGEDS_COMMIT,
            'archiveSha256': forgeds_digest,
        },
        'outputs': outputs,
        'captureWrapperSha256': sha(wrapper.read_bytes()),
    }
    proof['capturedCompilations']=[]
    for capture in sorted(Path(outputs['captures']).iterdir()):
        m=json.loads((capture/'manifest.json').read_text())
        proof['capturedCompilations'].append({'captureId':m['captureId'],'inputSha256':m['files']['stdin.bin']['sha256'],'outputSha256':m['files']['stdout.bin']['sha256'],'compilerSha256':m['compilerSha256']})
    preflight=work/'preflight.json';preflight.write_text(json.dumps(proof,indent=2))
    manifest=work/'manifest.json'
    run(['python3',Path(__file__).with_name('verify-contract-artifacts.py'),'--preflight',preflight,'--output',manifest])
    return {'DIESIS_ARTIFACT_PREFLIGHT':str(preflight),'DIESIS_ARTIFACT_MANIFEST':str(manifest),'DIESIS_ARTIFACTS_DIR':outputs['out'],'ABI_TYPEGEN':str(typegen)}


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--contracts',type=Path,required=True);parser.add_argument('--work',type=Path,required=True);parser.add_argument('--environment-output',type=Path,required=True)
    args=parser.parse_args();variables=qualify(args.contracts,args.work.resolve());args.environment_output.write_text(''.join(f'{k}={v}\n' for k,v in variables.items()))
